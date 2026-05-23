# Dashboard Redesign + Monthly Spending Target Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Overhaul the dashboard to a dark fintech aesthetic using CSS design tokens and add a per-month spending target feature with a progress ring.

**Architecture:** Part A — CSS design tokens in `theme.css` replace all inline styles across existing components via class-based styling. Part B — new `spending_targets` SQLite table, `GET/POST /target` backend endpoints, a pure `budgetStatus()` helper, and `BudgetRing`/`TargetEditor` React components added to the Overview tab.

**Tech Stack:** Node/Express + better-sqlite3, React 18 + Vite, Chart.js v4, `node:test` built-in test runner, ESM throughout.

---

## File Map

### New files
- `frontend/src/styles/theme.css` — CSS custom property tokens (palette, spacing, shadows, radii, font)
- `frontend/src/lib/budget.js` — pure `budgetStatus(spending, target)` helper
- `frontend/src/components/BudgetRing.jsx` — Chart.js doughnut ring with center "$X left"/"$X over"
- `frontend/src/components/TargetEditor.jsx` — inline input+Save to call `POST /target`
- `test/budget.test.js` — unit tests for `budgetStatus` (no-target, under, near, at-limit, over)

### Modified files
- `src/db.js` — add `spending_targets` table to `migrate()`, add `getTarget(month)` and `setTarget({month, amount})` functions
- `src/server.js` — add `GET /target` and `POST /target` endpoints
- `frontend/src/api.js` — add `getTarget(month)` and `saveTarget(month, amount)` exports
- `frontend/src/main.jsx` — import `./styles/theme.css`
- `frontend/src/App.jsx` — replace inline styles with CSS classes, pass `target` state to OverviewTab
- `frontend/src/tabs/OverviewTab.jsx` — add BudgetRing + TargetEditor; fetch `/target` in parallel with `/summary`
- `frontend/src/tabs/SpendingTab.jsx` — replace inline styles with CSS classes
- `frontend/src/tabs/CardsTab.jsx` — replace inline styles with CSS classes
- `frontend/src/components/StatCard.jsx` — replace inline styles with CSS classes
- `frontend/src/components/CategoryChart.jsx` — dark palette + transparent background + Chart.js dark defaults
- `frontend/src/components/CategoryBars.jsx` — replace inline styles with CSS classes
- `frontend/src/components/AccountNets.jsx` — replace inline styles with CSS classes
- `frontend/src/components/TransactionFeed.jsx` — replace inline styles with CSS classes
- `frontend/src/components/UtilizationCard.jsx` — replace inline styles with CSS classes
- `frontend/src/components/MonthSwitcher.jsx` — replace inline styles with CSS classes

---

## Task 1: Backend — `spending_targets` table + db queries

**Files:**
- Modify: `src/db.js`
- Test: `test/budget-db.test.js` (new)

- [ ] **Step 1: Write the failing test**

Create `test/budget-db.test.js`:

```js
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { openDb, getTarget, setTarget } from "../src/db.js";

before(() => {
  process.env.TOKEN_ENC_KEY = "a".repeat(64);
  process.env.API_SHARED_SECRET = "test";
  process.env.DATABASE_PATH = ":memory:";
  openDb(":memory:");
});

test("getTarget returns undefined when no target set", () => {
  const result = getTarget("2026-01");
  assert.equal(result, undefined);
});

test("setTarget upserts and getTarget retrieves", () => {
  setTarget({ month: "2026-01", amount: "2000.00" });
  const result = getTarget("2026-01");
  assert.equal(result.month, "2026-01");
  assert.equal(result.target_amount, "2000.00");
});

test("setTarget overwrites existing target for same month", () => {
  setTarget({ month: "2026-01", amount: "3000.00" });
  const result = getTarget("2026-01");
  assert.equal(result.target_amount, "3000.00");
});

test("targets are isolated per month", () => {
  setTarget({ month: "2026-02", amount: "1500.00" });
  const jan = getTarget("2026-01");
  const feb = getTarget("2026-02");
  assert.equal(jan.target_amount, "3000.00");
  assert.equal(feb.target_amount, "1500.00");
});
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
cd "/Users/amir/Documents/personal finance"
node --test test/budget-db.test.js
```

Expected: fails with "getTarget is not a function" or similar.

- [ ] **Step 3: Add `spending_targets` table to `migrate()` in `src/db.js`**

In `src/db.js`, inside the `migrate()` function, append to the `db.exec(...)` call (after the `card_limits` block, before the closing backtick):

```sql
    CREATE TABLE IF NOT EXISTS spending_targets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT UNIQUE NOT NULL,
      target_amount TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
```

- [ ] **Step 4: Add `getTarget` and `setTarget` exports to `src/db.js`**

Append to the bottom of `src/db.js`:

```js
// --- Spending targets ---
export function getTarget(month) {
  return db.prepare(`SELECT * FROM spending_targets WHERE month = ?`).get(month);
}

export function setTarget({ month, amount }) {
  db.prepare(
    `INSERT INTO spending_targets (month, target_amount)
     VALUES (?, ?)
     ON CONFLICT(month) DO UPDATE SET
       target_amount = excluded.target_amount, updated_at = datetime('now')`
  ).run(month, String(amount));
}
```

- [ ] **Step 5: Run tests to confirm all pass**

```bash
cd "/Users/amir/Documents/personal finance"
node --test test/budget-db.test.js
```

Expected: 4 passing tests.

- [ ] **Step 6: Confirm existing suite still passes**

```bash
node --test test/aggregate.test.js test/crypto.test.js test/sync.test.js
```

Expected: 20 passing tests.

- [ ] **Step 7: Commit**

```bash
git add src/db.js test/budget-db.test.js
git commit -m "feat: spending_targets table + getTarget/setTarget db queries"
```

---

## Task 2: Backend — `GET /target` and `POST /target` endpoints

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Add `getTarget` and `setTarget` to the import in `src/server.js`**

Find this line at the top of `src/server.js`:
```js
import * as db from "./db.js";
```

Replace with:
```js
import * as db from "./db.js";
```
(no change needed — `db.getTarget` and `db.setTarget` are already accessible via `* as db`).

- [ ] **Step 2: Add the two routes to `src/server.js`**

In `src/server.js`, find the block:
```js
  // Expose minimal client config to the Connect page (NOT the shared secret).
  app.get("/config.json", (_req, res) => {
```

Insert the two new routes immediately before it:

```js
  // Monthly spending targets
  app.get("/target", requireSecret, (req, res) => {
    const { month } = req.query;
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: "month must be YYYY-MM" });
    }
    const row = db.getTarget(month);
    res.json({ month, target: row ? Number(row.target_amount) : null });
  });

  app.post("/target", requireSecret, (req, res) => {
    const { month, amount } = req.body || {};
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: "month must be YYYY-MM" });
    }
    const num = parseFloat(amount);
    if (isNaN(num) || num <= 0) {
      return res.status(400).json({ error: "amount must be numeric and > 0" });
    }
    db.setTarget({ month, amount: String(num) });
    res.json({ month, target: num });
  });

```

- [ ] **Step 3: Manual smoke test**

```bash
cd "/Users/amir/Documents/personal finance"
npm run dev &
sleep 2
SECRET=$(grep API_SHARED_SECRET .env | cut -d= -f2)
curl -s -H "Authorization: Bearer $SECRET" "http://localhost:4000/target?month=2026-05"
# Expected: {"month":"2026-05","target":null}

curl -s -X POST -H "Authorization: Bearer $SECRET" -H "Content-Type: application/json" \
  -d '{"month":"2026-05","amount":2000}' http://localhost:4000/target
# Expected: {"month":"2026-05","target":2000}

curl -s -H "Authorization: Bearer $SECRET" "http://localhost:4000/target?month=2026-05"
# Expected: {"month":"2026-05","target":2000}

curl -s -H "Authorization: Bearer $SECRET" "http://localhost:4000/target?month=bad"
# Expected: {"error":"month must be YYYY-MM"} with status 400

kill %1
```

- [ ] **Step 4: Commit**

```bash
git add src/server.js
git commit -m "feat: GET /target and POST /target endpoints"
```

---

## Task 3: Pure helper — `budgetStatus` + unit tests

**Files:**
- Create: `frontend/src/lib/budget.js`
- Create: `test/budget.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/budget.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetStatus } from "../frontend/src/lib/budget.js";

test("no target returns state=none", () => {
  const s = budgetStatus(500, null);
  assert.equal(s.hasTarget, false);
  assert.equal(s.state, "none");
  assert.equal(s.pct, null);
  assert.equal(s.remaining, null);
});

test("under budget (< 75%) returns state=under", () => {
  const s = budgetStatus(500, 2000);
  assert.equal(s.hasTarget, true);
  assert.equal(s.spent, 500);
  assert.equal(s.target, 2000);
  assert.equal(s.remaining, 1500);
  assert.equal(s.pct, 25);
  assert.equal(s.state, "under");
});

test("near budget (>= 75%, < 100%) returns state=near", () => {
  const s = budgetStatus(1600, 2000);
  assert.equal(s.pct, 80);
  assert.equal(s.state, "near");
});

test("exactly at budget (100%) returns state=over", () => {
  const s = budgetStatus(2000, 2000);
  assert.equal(s.pct, 100);
  assert.equal(s.state, "over");
});

test("over budget (> 100%) returns state=over with negative remaining", () => {
  const s = budgetStatus(2500, 2000);
  assert.equal(s.pct, 125);
  assert.equal(s.remaining, -500);
  assert.equal(s.state, "over");
});
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
cd "/Users/amir/Documents/personal finance"
node --test test/budget.test.js
```

Expected: fails with "Cannot find module" or "budgetStatus is not a function".

- [ ] **Step 3: Create `frontend/src/lib/budget.js`**

```js
export function budgetStatus(spending, target) {
  if (target == null) {
    return { hasTarget: false, spent: spending, target: null, remaining: null, pct: null, state: "none" };
  }
  const spent = Number(spending) || 0;
  const tgt = Number(target);
  const remaining = tgt - spent;
  const pct = (spent / tgt) * 100;
  const state = pct >= 100 ? "over" : pct >= 75 ? "near" : "under";
  return { hasTarget: true, spent, target: tgt, remaining, pct, state };
}
```

- [ ] **Step 4: Run test to confirm all 5 pass**

```bash
node --test test/budget.test.js
```

Expected: 5 passing.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/budget.js test/budget.test.js
git commit -m "feat: budgetStatus pure helper with unit tests"
```

---

## Task 4: CSS design tokens — `theme.css`

**Files:**
- Create: `frontend/src/styles/theme.css`
- Modify: `frontend/src/main.jsx`

- [ ] **Step 1: Create `frontend/src/styles/theme.css`**

```css
:root {
  --bg: #0e1116;
  --surface: #171b22;
  --surface-2: #1e242d;
  --border: #2a313c;
  --text: #e6e9ef;
  --text-dim: #8b95a5;

  --pos: #34d399;
  --neg: #fb7185;
  --warn: #fbbf24;
  --accent: #8b5cf6;
  --accent-2: #22d3ee;

  --s1: 0.25rem;
  --s2: 0.5rem;
  --s3: 0.75rem;
  --s4: 1rem;
  --s5: 1.5rem;
  --s6: 2rem;

  --r-sm: 8px;
  --r: 14px;
  --r-lg: 20px;

  --shadow: 0 2px 12px rgba(0,0,0,0.4);
  --glow: 0 0 16px rgba(139,92,246,0.25);

  --font: "Inter", system-ui, -apple-system, sans-serif;
}

*, *::before, *::after { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font);
  -webkit-font-smoothing: antialiased;
}

.tabular { font-variant-numeric: tabular-nums; }

/* App shell */
.app-shell {
  max-width: 960px;
  margin: 0 auto;
  padding: var(--s4);
}

.page-title {
  font-size: 1.5rem;
  font-weight: 800;
  margin: 0 0 var(--s4) 0;
  background: linear-gradient(90deg, var(--accent), var(--accent-2));
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

/* Tab nav */
.tab-nav {
  display: flex;
  gap: var(--s2);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r);
  padding: var(--s1);
  margin-bottom: var(--s5);
}

.tab-btn {
  flex: 1;
  padding: var(--s2) var(--s4);
  border: none;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-dim);
  font-size: 0.9rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
}

.tab-btn:hover { color: var(--text); background: var(--surface-2); }

.tab-btn.active {
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  color: #fff;
  font-weight: 700;
  box-shadow: var(--glow);
}

/* Card */
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: var(--s4) var(--s5);
  box-shadow: var(--shadow);
  transition: transform 0.15s, box-shadow 0.15s;
}

.card:hover { transform: translateY(-1px); box-shadow: var(--shadow), var(--glow); }

/* StatCard */
.stat-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: var(--s4) var(--s5);
  min-width: 160px;
  box-shadow: var(--shadow);
}

.stat-card .label { color: var(--text-dim); font-size: 0.85rem; margin-bottom: var(--s1); }
.stat-card .value { font-size: 1.8rem; font-weight: 700; font-variant-numeric: tabular-nums; }

/* Net display */
.net-block { margin: var(--s4) 0; }
.net-label { color: var(--text-dim); font-size: 0.85rem; margin-bottom: var(--s1); }
.net-value { font-size: 2.6rem; font-weight: 800; font-variant-numeric: tabular-nums; }
.net-value.pos { color: var(--pos); }
.net-value.neg { color: var(--neg); }

/* Stat row */
.stat-row { display: flex; gap: var(--s4); margin-top: var(--s4); flex-wrap: wrap; }

/* Month switcher */
.month-switcher {
  display: flex;
  align-items: center;
  gap: var(--s3);
  margin: var(--s4) 0;
}

.month-btn {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  color: var(--text);
  padding: var(--s1) var(--s3);
  cursor: pointer;
  font-size: 1rem;
}

.month-btn:disabled { opacity: 0.3; cursor: default; }
.month-label { font-weight: 700; font-size: 1rem; min-width: 5rem; text-align: center; }

/* Section headings */
.section-title { font-size: 1.1rem; font-weight: 700; margin: var(--s5) 0 var(--s3) 0; }
.sub-title { font-size: 1rem; font-weight: 600; margin: var(--s5) 0 var(--s2) 0; }

/* Divider rows */
.row-divider {
  display: flex;
  justify-content: space-between;
  padding: var(--s2) 0;
  border-bottom: 1px solid var(--border);
}

.row-divider:last-child { border-bottom: none; }

/* Category bars */
.bar-track { background: var(--surface-2); border-radius: 4px; height: 8px; margin-top: var(--s1); }
.bar-fill { height: 8px; border-radius: 4px; background: linear-gradient(90deg, var(--accent), var(--accent-2)); }

/* Utilization bar */
.util-track { background: var(--surface-2); border-radius: 5px; height: 10px; margin: var(--s2) 0; }

/* Error banner */
.error-banner {
  background: rgba(251,113,133,0.12);
  border: 1px solid rgba(251,113,133,0.3);
  color: var(--neg);
  padding: var(--s2) var(--s4);
  border-radius: var(--r);
  margin-bottom: var(--s4);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.error-banner button {
  background: none;
  border: none;
  color: var(--neg);
  cursor: pointer;
  font-size: 1.1rem;
}

/* Refresh button */
.btn {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  color: var(--text);
  padding: var(--s2) var(--s4);
  cursor: pointer;
  font-size: 0.85rem;
  transition: background 0.15s;
}

.btn:hover { background: var(--surface); border-color: var(--accent); }

/* Dim note */
.dim-note { color: var(--text-dim); font-size: 0.8rem; margin-top: var(--s5); }

/* Budget ring area */
.budget-section {
  margin-top: var(--s5);
  display: flex;
  align-items: center;
  gap: var(--s5);
  flex-wrap: wrap;
}

.budget-ring-wrap { width: 180px; flex-shrink: 0; }

.budget-info .budget-remaining {
  font-size: 1.6rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.budget-info .budget-of { color: var(--text-dim); font-size: 0.85rem; margin-top: var(--s1); }

.budget-info .budget-state-label { font-size: 0.8rem; margin-top: var(--s1); }

/* TargetEditor */
.target-editor { margin-top: var(--s3); display: flex; gap: var(--s2); align-items: center; flex-wrap: wrap; }

.target-input {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  color: var(--text);
  padding: var(--s2) var(--s3);
  font-size: 0.95rem;
  width: 130px;
}

.target-input:focus { outline: none; border-color: var(--accent); }

.target-cta { color: var(--text-dim); font-size: 0.9rem; margin-bottom: var(--s2); }

.inline-err { color: var(--neg); font-size: 0.8rem; margin-top: var(--s1); }

/* inline soft error inside overview */
.soft-err { color: var(--warn); font-size: 0.85rem; margin-top: var(--s3); }
```

- [ ] **Step 2: Import `theme.css` in `frontend/src/main.jsx`**

Read `frontend/src/main.jsx` first. It likely looks like:
```js
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
```

Add the import at the top:
```js
import "./styles/theme.css";
```

Full file after edit:
```js
import "./styles/theme.css";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
```

- [ ] **Step 3: Verify CSS loads (visual check)**

```bash
cd "/Users/amir/Documents/personal finance/frontend"
npm run dev
```

Open `http://localhost:5173` — background should now be dark (`#0e1116`). The dashboard will look broken until components are restyled (that's expected at this step).

- [ ] **Step 4: Commit**

```bash
git add frontend/src/styles/theme.css frontend/src/main.jsx
git commit -m "feat: theme.css design tokens + dark body background"
```

---

## Task 5: Restyle existing components (dark theme)

**Files:**
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/tabs/OverviewTab.jsx`
- Modify: `frontend/src/tabs/SpendingTab.jsx`
- Modify: `frontend/src/tabs/CardsTab.jsx`
- Modify: `frontend/src/components/StatCard.jsx`
- Modify: `frontend/src/components/MonthSwitcher.jsx`
- Modify: `frontend/src/components/CategoryChart.jsx`
- Modify: `frontend/src/components/CategoryBars.jsx`
- Modify: `frontend/src/components/AccountNets.jsx`
- Modify: `frontend/src/components/TransactionFeed.jsx`
- Modify: `frontend/src/components/UtilizationCard.jsx`

- [ ] **Step 1: Restyle `frontend/src/App.jsx`**

Replace the full file content:

```jsx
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
      {tab === "Overview" && <OverviewTab summary={summary} onMonth={(m) => loadSummary(m)} />}
      {tab === "Spending" && <SpendingTab summary={summary} txns={txns} />}
      {tab === "Cards" && <CardsTab util={util} onSaveLimit={onSaveLimit} onRefresh={onRefresh} />}
    </div>
  );
}
```

- [ ] **Step 2: Restyle `frontend/src/components/StatCard.jsx`**

```jsx
import { money } from "../lib/format.js";

export default function StatCard({ label, value, accent }) {
  return (
    <div className="stat-card">
      <div className="label">{label}</div>
      <div className="value tabular" style={{ color: accent || "var(--text)" }}>{money(value)}</div>
    </div>
  );
}
```

- [ ] **Step 3: Restyle `frontend/src/components/MonthSwitcher.jsx`**

```jsx
export default function MonthSwitcher({ months, value, onChange }) {
  if (!months || months.length === 0) return null;
  const idx = months.indexOf(value);
  const go = (delta) => {
    const next = months[idx + delta];
    if (next) onChange(next);
  };
  return (
    <div className="month-switcher">
      <button className="month-btn" onClick={() => go(1)} disabled={idx >= months.length - 1}>←</button>
      <span className="month-label">{value}</span>
      <button className="month-btn" onClick={() => go(-1)} disabled={idx <= 0}>→</button>
    </div>
  );
}
```

- [ ] **Step 4: Restyle `frontend/src/tabs/OverviewTab.jsx`**

(This is a temporary version — Task 6 will add BudgetRing. Just restyle for now.)

```jsx
import StatCard from "../components/StatCard.jsx";
import MonthSwitcher from "../components/MonthSwitcher.jsx";

export default function OverviewTab({ summary, onMonth }) {
  if (!summary) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;
  return (
    <div>
      <MonthSwitcher months={summary.months} value={summary.month} onChange={onMonth} />
      <div className="net-block">
        <div className="net-label">Net this month</div>
        <div className={`net-value tabular ${summary.net < 0 ? "neg" : "pos"}`}>
          {summary.net < 0 ? "−" : ""}${Math.abs(summary.net).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
      </div>
      <div className="stat-row">
        <StatCard label="Income" value={summary.income} accent="var(--pos)" />
        <StatCard label="Spending" value={summary.spending} accent="var(--neg)" />
      </div>
      <p className="dim-note">Note: figures use sandbox data and are uncalibrated until real banks are connected.</p>
    </div>
  );
}
```

- [ ] **Step 5: Restyle `frontend/src/tabs/SpendingTab.jsx`**

```jsx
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
```

- [ ] **Step 6: Restyle `frontend/src/tabs/CardsTab.jsx`**

```jsx
import UtilizationCard from "../components/UtilizationCard.jsx";
import { money, pct } from "../lib/format.js";

export default function CardsTab({ util, onSaveLimit, onRefresh }) {
  if (!util) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 className="section-title" style={{ margin: 0 }}>Credit utilization</h2>
        <button className="btn" onClick={onRefresh}>Refresh balances</button>
      </div>
      {util.cards.length === 0 ? (
        <p style={{ color: "var(--text-dim)" }}>No credit cards connected.</p>
      ) : (
        <>
          <div className="card" style={{ margin: "var(--s4) 0" }}>
            <div style={{ color: "var(--text-dim)" }}>Overall</div>
            <div className="net-value tabular" style={{ fontSize: "1.8rem" }}>{pct(util.overall.pct)}</div>
            <div style={{ color: "var(--text-dim)", fontSize: ".85rem" }}>
              {money(util.overall.balance)} of {money(util.overall.limit)}
            </div>
          </div>
          {util.cards.map((c) => (
            <UtilizationCard key={c.accountId} card={c} onSaveLimit={onSaveLimit} />
          ))}
        </>
      )}
      <p className="dim-note">Sandbox balances are randomized; utilization calibrates with real cards.</p>
    </div>
  );
}
```

- [ ] **Step 7: Restyle `frontend/src/components/CategoryChart.jsx`**

```jsx
import { Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from "chart.js";
ChartJS.register(ArcElement, Tooltip, Legend);

const PALETTE = ["#8b5cf6","#22d3ee","#34d399","#fbbf24","#fb7185","#60a5fa","#a78bfa","#6ee7b7","#fcd34d","#f9a8d4"];

const OPTIONS = {
  plugins: {
    legend: { labels: { color: "#8b95a5", font: { size: 12 } } },
    tooltip: {
      backgroundColor: "#1e242d",
      titleColor: "#e6e9ef",
      bodyColor: "#8b95a5",
      borderColor: "#2a313c",
      borderWidth: 1,
    },
  },
  cutout: "68%",
};

export default function CategoryChart({ byCategory }) {
  if (!byCategory || byCategory.length === 0) {
    return <p style={{ color: "var(--text-dim)" }}>No spending this month.</p>;
  }
  const data = {
    labels: byCategory.map((c) => c.category),
    datasets: [{
      data: byCategory.map((c) => c.total),
      backgroundColor: byCategory.map((_, i) => PALETTE[i % PALETTE.length]),
      borderWidth: 0,
    }],
  };
  return <div style={{ maxWidth: 300, background: "transparent" }}><Doughnut data={data} options={OPTIONS} /></div>;
}
```

- [ ] **Step 8: Restyle `frontend/src/components/CategoryBars.jsx`**

```jsx
import { money } from "../lib/format.js";

export default function CategoryBars({ byCategory }) {
  if (!byCategory || byCategory.length === 0) return null;
  const max = Math.max(...byCategory.map((c) => c.total), 1);
  return (
    <div style={{ marginTop: "var(--s4)" }}>
      {byCategory.map((c) => (
        <div key={c.category} style={{ margin: "var(--s2) 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".85rem", color: "var(--text-dim)" }}>
            <span>{c.category}</span>
            <span className="tabular" style={{ color: "var(--text)" }}>{money(c.total)}</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${(c.total / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 9: Restyle `frontend/src/components/AccountNets.jsx`**

```jsx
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
```

- [ ] **Step 10: Restyle `frontend/src/components/TransactionFeed.jsx`**

```jsx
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
```

- [ ] **Step 11: Restyle `frontend/src/components/UtilizationCard.jsx`**

```jsx
import { useState } from "react";
import { money, pct } from "../lib/format.js";

function utilColor(p) {
  if (p == null) return "var(--text-dim)";
  if (p > 50) return "var(--neg)";
  if (p >= 30) return "var(--warn)";
  return "var(--pos)";
}

export default function UtilizationCard({ card, onSaveLimit }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(card.limit ?? "");
  return (
    <div className="card" style={{ marginBottom: "var(--s3)" }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>{card.accountName} {card.lastFour ? `••${card.lastFour}` : ""}</strong>
        <span className="tabular" style={{ color: utilColor(card.pct), fontWeight: 700 }}>{pct(card.pct)}</span>
      </div>
      <div className="util-track">
        <div style={{
          width: `${Math.min(card.pct ?? 0, 100)}%`,
          background: utilColor(card.pct),
          height: 10,
          borderRadius: 5,
        }} />
      </div>
      <div style={{ color: "var(--text-dim)", fontSize: ".85rem" }}>
        {money(card.balance)} of {card.limit != null ? money(card.limit) : "no limit"} ({card.limitSource})
      </div>
      {editing ? (
        <div style={{ marginTop: "var(--s2)", display: "flex", gap: "var(--s2)" }}>
          <input
            className="target-input"
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder="limit"
          />
          <button className="btn" onClick={() => { onSaveLimit(card.accountId, val); setEditing(false); }}>Save</button>
        </div>
      ) : (
        <button className="btn" style={{ marginTop: "var(--s2)" }} onClick={() => setEditing(true)}>
          {card.limit != null ? "Edit limit" : "Set a limit"}
        </button>
      )}
    </div>
  );
}
```

- [ ] **Step 12: Visual check in browser**

```bash
cd "/Users/amir/Documents/personal finance/frontend"
npm run dev
```

Open `http://localhost:5173`. Verify:
- Dark background, white text
- Gradient page title
- Pill tab nav with accent gradient on active tab
- Cards have dark surface + border
- Category bars use accent gradient fills
- Transaction rows have dark dividers
- Positive amounts in emerald, negative in rose

- [ ] **Step 13: Commit**

```bash
git add frontend/src/App.jsx \
  frontend/src/tabs/OverviewTab.jsx \
  frontend/src/tabs/SpendingTab.jsx \
  frontend/src/tabs/CardsTab.jsx \
  frontend/src/components/StatCard.jsx \
  frontend/src/components/MonthSwitcher.jsx \
  frontend/src/components/CategoryChart.jsx \
  frontend/src/components/CategoryBars.jsx \
  frontend/src/components/AccountNets.jsx \
  frontend/src/components/TransactionFeed.jsx \
  frontend/src/components/UtilizationCard.jsx
git commit -m "feat: dark fintech theme — restyle all components with CSS classes"
```

---

## Task 6: `api.js` additions — `getTarget` and `saveTarget`

**Files:**
- Modify: `frontend/src/api.js`

- [ ] **Step 1: Add `getTarget` and `saveTarget` exports**

Append to `frontend/src/api.js`:

```js
export const getTarget = (month) => request(`/target?month=${month}`);
export const saveTarget = (month, amount) =>
  request(`/target`, { method: "POST", body: JSON.stringify({ month, amount }) });
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/api.js
git commit -m "feat: getTarget and saveTarget api helpers"
```

---

## Task 7: `BudgetRing` and `TargetEditor` components

**Files:**
- Create: `frontend/src/components/BudgetRing.jsx`
- Create: `frontend/src/components/TargetEditor.jsx`

- [ ] **Step 1: Create `frontend/src/components/TargetEditor.jsx`**

```jsx
import { useState } from "react";
import { saveTarget } from "../api.js";

export default function TargetEditor({ month, currentTarget, onSaved }) {
  const [val, setVal] = useState(currentTarget != null ? String(currentTarget) : "");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setErr("");
    const num = parseFloat(val);
    if (isNaN(num) || num <= 0) {
      setErr("Enter a number greater than 0");
      return;
    }
    setSaving(true);
    try {
      const res = await saveTarget(month, num);
      onSaved(res.target);
    } catch (e) {
      setErr(e.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      {currentTarget == null && (
        <div className="target-cta">Set a monthly spending target</div>
      )}
      <div className="target-editor">
        <input
          className="target-input"
          type="number"
          min="1"
          step="any"
          placeholder="e.g. 2000"
          value={val}
          onChange={(e) => setVal(e.target.value)}
        />
        <button className="btn" onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : currentTarget != null ? "Update" : "Set target"}
        </button>
      </div>
      {err && <div className="inline-err">{err}</div>}
    </div>
  );
}
```

- [ ] **Step 2: Create `frontend/src/components/BudgetRing.jsx`**

```jsx
import { Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, Tooltip } from "chart.js";
import { budgetStatus } from "../lib/budget.js";
import TargetEditor from "./TargetEditor.jsx";
import { money } from "../lib/format.js";

ChartJS.register(ArcElement, Tooltip);

const STATE_COLOR = {
  under: "var(--pos)",
  near: "var(--warn)",
  over: "var(--neg)",
};

export default function BudgetRing({ spending, target, month, onTargetSaved }) {
  const status = budgetStatus(spending, target);

  if (status.state === "none") {
    return (
      <div className="budget-section">
        <div>
          <TargetEditor month={month} currentTarget={null} onSaved={onTargetSaved} />
        </div>
      </div>
    );
  }

  const pct = Math.min(status.pct, 100);
  const color = STATE_COLOR[status.state];
  const track = "var(--surface-2)";

  const data = {
    datasets: [{
      data: [pct, 100 - pct],
      backgroundColor: [color, track],
      borderWidth: 0,
      cutout: "76%",
    }],
  };

  const options = {
    plugins: { tooltip: { enabled: false } },
    animation: false,
  };

  const remaining = Math.abs(status.remaining);
  const isOver = status.state === "over";

  return (
    <div className="budget-section">
      <div className="budget-ring-wrap">
        <Doughnut data={data} options={options} />
      </div>
      <div className="budget-info">
        <div className="budget-remaining tabular" style={{ color }}>
          {isOver ? "−" : ""}{money(remaining)} {isOver ? "over" : "left"}
        </div>
        <div className="budget-of">of {money(status.target)} target</div>
        <div className="budget-state-label" style={{ color: "var(--text-dim)" }}>
          {status.pct.toFixed(0)}% spent
        </div>
        <TargetEditor month={month} currentTarget={status.target} onSaved={onTargetSaved} />
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/BudgetRing.jsx frontend/src/components/TargetEditor.jsx
git commit -m "feat: BudgetRing and TargetEditor components"
```

---

## Task 8: Wire BudgetRing into OverviewTab

**Files:**
- Modify: `frontend/src/tabs/OverviewTab.jsx`
- Modify: `frontend/src/App.jsx`

- [ ] **Step 1: Update `frontend/src/App.jsx` to fetch target in parallel and pass to OverviewTab**

Replace the full file:

```jsx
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
        />
      )}
      {tab === "Spending" && <SpendingTab summary={summary} txns={txns} />}
      {tab === "Cards" && <CardsTab util={util} onSaveLimit={onSaveLimit} onRefresh={onRefresh} />}
    </div>
  );
}
```

- [ ] **Step 2: Update `frontend/src/tabs/OverviewTab.jsx` to include BudgetRing**

```jsx
import StatCard from "../components/StatCard.jsx";
import MonthSwitcher from "../components/MonthSwitcher.jsx";
import BudgetRing from "../components/BudgetRing.jsx";

export default function OverviewTab({ summary, target, month, onMonth, onTargetSaved }) {
  if (!summary) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;
  return (
    <div>
      <MonthSwitcher months={summary.months} value={summary.month} onChange={onMonth} />
      <div className="net-block">
        <div className="net-label">Net this month</div>
        <div className={`net-value tabular ${summary.net < 0 ? "neg" : "pos"}`}>
          {summary.net < 0 ? "−" : ""}${Math.abs(summary.net).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
      </div>
      <div className="stat-row">
        <StatCard label="Income" value={summary.income} accent="var(--pos)" />
        <StatCard label="Spending" value={summary.spending} accent="var(--neg)" />
      </div>
      {month && target !== undefined && (
        <BudgetRing
          spending={summary.spending}
          target={target}
          month={month}
          onTargetSaved={onTargetSaved}
        />
      )}
      <p className="dim-note">Note: figures use sandbox data and are uncalibrated until real banks are connected.</p>
    </div>
  );
}
```

- [ ] **Step 3: Visual check — full budget feature**

Start both servers:
```bash
cd "/Users/amir/Documents/personal finance"
npm run dev &
cd frontend && npm run dev
```

Open `http://localhost:5173`. On the Overview tab:
- Should show "Set a monthly spending target" prompt with input + button (no target yet)
- Enter `2000`, click "Set target" → ring appears showing % spent with color
- Switch months → ring reloads for that month's target (empty prompt if not set)
- Set a target > current spending → emerald ring
- Enter a target less than spending → rose ring

- [ ] **Step 4: Commit**

```bash
git add frontend/src/App.jsx frontend/src/tabs/OverviewTab.jsx
git commit -m "feat: wire BudgetRing into OverviewTab with parallel target fetch"
```

---

## Task 9: Run full test suite and verify

- [ ] **Step 1: Run all backend tests**

```bash
cd "/Users/amir/Documents/personal finance"
node --test test/aggregate.test.js test/crypto.test.js test/sync.test.js test/budget-db.test.js test/budget.test.js
```

Expected: 29 tests passing (20 existing + 4 budget-db + 5 budget helper).

- [ ] **Step 2: Final visual smoke test**

Open `http://localhost:5173` and verify:
1. **Overview tab**: dark theme, gradient title, pill nav, net/income/spending cards, BudgetRing or "Set target" prompt
2. **Spending tab**: dark donut chart with accent palette, gradient bar fills, divider rows
3. **Cards tab**: dark card per credit account, green/amber/rose utilization, refresh button
4. **Error states**: enter bad value in target editor → inline red error
5. **Month switch**: clicking ← / → reloads ring for that month

- [ ] **Step 3: Final commit (if any cleanup needed)**

```bash
git add -p  # stage any cleanup
git commit -m "chore: final polish after visual smoke test"
```

---

## Self-Review

**Spec coverage check:**
- ✅ `theme.css` tokens (palette, spacing, radii, shadows, font) — Task 4
- ✅ App shell, tab nav, cards, StatCard, donut, bars, AccountNets/TransactionFeed, UtilizationCard dark restyle — Task 5
- ✅ Chart.js dark tooltip/legend config — Task 5, Step 7
- ✅ Error banner rose-tinted glass — Task 4 (`.error-banner`)
- ✅ `spending_targets` table in `migrate()` — Task 1
- ✅ `getTarget` / `setTarget` db functions — Task 1
- ✅ `GET /target` + `POST /target` endpoints with validation — Task 2
- ✅ `budgetStatus()` pure helper with unit tests (none/under/near/at/over) — Task 3
- ✅ `BudgetRing.jsx` with Chart.js doughnut, center text, state color — Task 7
- ✅ `TargetEditor.jsx` with inline error, onSaved callback — Task 7
- ✅ `OverviewTab` with BudgetRing wired — Task 8
- ✅ Parallel `/summary` + `/target` fetch — Task 8
- ✅ Month switch reloads target — Task 8 (setTarget(undefined) before loadSummary)
- ✅ `api.js` additions — Task 6
- ✅ 20 existing tests still pass — Task 9
- ✅ iOS-readiness: target persistence server-side, `budgetStatus` is a pure math function any client can reimplement

**No placeholders found.**

**Type consistency:** `budgetStatus` return shape used consistently in `BudgetRing`. `onTargetSaved(target: number)` flows from `TargetEditor` → `BudgetRing` → `OverviewTab` → `App` consistently.
