# Dashboard Frontend v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A React + Vite dashboard (Overview / Spending / Cards tabs) over the existing Teller backend, with new server-side aggregation endpoints (`/summary`, `/utilization`, `/card-limits`, `/balances/refresh`) and balance/limit storage. All business logic stays server-side so a future iOS client reuses the same API.

**Architecture:** Backend gains 2 SQLite tables (`balances`, `card_limits`), a `listBalances` Teller call, balance fetching inside `syncEnrollment`, and 4 read/write endpoints that compute income/spend (sign-logic branched on account type) and utilization. Frontend is a thin Vite SPA proxying `/api/*` → `:4000`, sending the sessionStorage Bearer secret, rendering display-ready JSON with Chart.js.

**Tech Stack:** Existing: Node/Express, better-sqlite3, `node:test`. New: Vite, React 18, `react-chartjs-2` + `chart.js`.

**Reference:** spec at `docs/superpowers/specs/2026-05-23-dashboard-frontend-v1-design.md`. Sign Logic table is the source of truth for income/spend.

---

## File Structure

| File | Responsibility |
|------|----------------|
| `src/db.js` (modify) | Add `balances` + `card_limits` tables; add balance/limit queries; add a transactions+accounts join query for summary. |
| `src/teller.js` (modify) | Add `listBalances(accessToken, accountId)`. |
| `src/sync.js` (modify) | After upserting accounts, fetch+upsert balances; compute credit `teller_hint`. Non-fatal on failure. |
| `src/aggregate.js` (create) | Pure functions: `summarize(rows)` and `utilization(cards)` implementing the Sign Logic. Unit-tested. |
| `src/server.js` (modify) | Add `/summary`, `/utilization`, `/card-limits`, `/balances/refresh` routes. |
| `test/aggregate.test.js` (create) | Sign-logic + utilization math tests over fixtures. |
| `frontend/` (create) | Vite React SPA: api/secret/format libs, components, three tabs. |

Build order: backend data layer → aggregation (TDD) → endpoints → frontend scaffold → tabs. Each task commits independently.

---

## Task 1: New tables + balance/limit queries (db.js)

**Files:**
- Modify: `src/db.js` (migrate at line 56; append queries near end)

- [ ] **Step 1: Add the two tables to `migrate()`**

In `src/db.js`, find these lines (end of the schema string, ~line 55-57):
```js
    CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date);
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
  `);
}
```
Replace with:
```js
    CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date);
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
    CREATE TABLE IF NOT EXISTS balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      ledger TEXT,
      available TEXT,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(account_id)
    );
    CREATE TABLE IF NOT EXISTS card_limits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      manual_limit TEXT,
      teller_hint TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(account_id)
    );
  `);
}
```

- [ ] **Step 2: Append new query functions to `src/db.js`**

Add these exports at the end of the file (after `getDb`):
```js
// --- Balances ---
export function upsertBalance({ accountId, ledger, available }) {
  db.prepare(
    `INSERT INTO balances (account_id, ledger, available, fetched_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(account_id) DO UPDATE SET
       ledger = excluded.ledger, available = excluded.available, fetched_at = datetime('now')`
  ).run(accountId, ledger ?? null, available ?? null);
}

// --- Card limits ---
export function upsertCardLimitHint({ accountId, tellerHint }) {
  db.prepare(
    `INSERT INTO card_limits (account_id, teller_hint, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(account_id) DO UPDATE SET
       teller_hint = excluded.teller_hint, updated_at = datetime('now')`
  ).run(accountId, tellerHint ?? null);
}

export function setManualCardLimit({ accountId, manualLimit }) {
  db.prepare(
    `INSERT INTO card_limits (account_id, manual_limit, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(account_id) DO UPDATE SET
       manual_limit = excluded.manual_limit, updated_at = datetime('now')`
  ).run(accountId, manualLimit ?? null);
}

// Credit accounts joined with their balance + limit (for utilization).
export function listCreditCardsWithBalances() {
  return db
    .prepare(
      `SELECT a.id AS account_id, a.name AS account_name, a.last_four,
              b.ledger, b.available,
              cl.manual_limit, cl.teller_hint
       FROM accounts a
       LEFT JOIN balances b ON b.account_id = a.id
       LEFT JOIN card_limits cl ON cl.account_id = a.id
       WHERE a.type = 'credit'`
    )
    .all();
}

// Transactions for a month joined with account type (for summary sign-logic).
export function listMonthRowsWithType(month) {
  return db
    .prepare(
      `SELECT t.amount, t.teller_category, a.type AS account_type,
              a.name AS account_name
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE substr(t.date,1,7) = ?`
    )
    .all(month);
}

// Distinct YYYY-MM list (newest first) for the month switcher.
export function listMonths() {
  return db
    .prepare(`SELECT DISTINCT substr(date,1,7) AS m FROM transactions ORDER BY m DESC`)
    .all()
    .map((r) => r.m);
}

// All active enrollments (for balance refresh). status defaults to 'active'.
export function listActiveEnrollments() {
  return db.prepare(`SELECT * FROM enrollments WHERE status = 'active'`).all();
}
```

- [ ] **Step 3: Smoke-test the new schema + queries**

Run:
```bash
TOKEN_ENC_KEY=$(openssl rand -hex 32) API_SHARED_SECRET=t DATABASE_PATH=./data/s1.db node -e "
import('./src/db.js').then(m=>{
  m.openDb();
  const eid=m.upsertEnrollment({tellerEnrollmentId:'e1',accessToken:'t1'});
  const aid=m.upsertAccount({enrollmentId:eid,tellerAccountId:'a1',name:'Plat',type:'credit',subtype:'credit_card',lastFour:'1234'});
  m.upsertBalance({accountId:aid,ledger:'500.00',available:'4500.00'});
  m.upsertCardLimitHint({accountId:aid,tellerHint:'5000.00'});
  m.setManualCardLimit({accountId:aid,manualLimit:'6000.00'});
  const cards=m.listCreditCardsWithBalances();
  console.log('card:', JSON.stringify(cards[0]));
  console.log('months:', JSON.stringify(m.listMonths()));
});"
rm -f ./data/s1.db*
```
Expected: card shows `ledger:"500.00"`, `manual_limit:"6000.00"`, `teller_hint:"5000.00"`; months `[]` (no tx inserted).

- [ ] **Step 4: Run full suite (no regressions)**

Run: `npm test`
Expected: 13 pass, 0 fail (existing tests unaffected by additive schema).

- [ ] **Step 5: Commit**

```bash
git add src/db.js
git commit -m "feat: balances and card_limits tables with queries for utilization and summary"
```

---

## Task 2: Teller listBalances + balance sync (teller.js, sync.js)

**Files:**
- Modify: `src/teller.js`
- Modify: `src/sync.js`

- [ ] **Step 1: Add `listBalances` to `src/teller.js`**

After the existing `listTransactions` export, append:
```js
// GET /accounts/:id/balances → { ledger, available, ... } (single object).
export async function listBalances(accessToken, accountId) {
  return tellerGet(`/accounts/${accountId}/balances`, accessToken);
}
```

- [ ] **Step 2: Verify the module still loads**

Run: `TOKEN_ENC_KEY=$(openssl rand -hex 32) API_SHARED_SECRET=t node -e "import('./src/teller.js').then(m=>console.log('exports:', Object.keys(m).join(',')))"`
Expected: `exports: listAccounts,listTransactions,listBalances`

- [ ] **Step 3: Wire balance fetch into `syncEnrollment` (sync.js)**

In `src/sync.js`, the dynamic import currently is:
```js
  const [db, { listAccounts, listTransactions }] = await Promise.all([
    import("./db.js"),
    import("./teller.js"),
  ]);
```
Replace with (add `listBalances`):
```js
  const [db, { listAccounts, listTransactions, listBalances }] = await Promise.all([
    import("./db.js"),
    import("./teller.js"),
  ]);
```

Then find the account upsert loop:
```js
  const apiAccounts = await listAccounts(accessToken);
  for (const a of apiAccounts) {
    db.upsertAccount({
      enrollmentId: enrollmentRow.id,
      tellerAccountId: a.id,
      name: a.name,
      type: a.type,
      subtype: a.subtype,
      lastFour: a.last_four,
    });
  }
```
Replace with (adds balance + credit-limit-hint fetch; non-fatal):
```js
  const apiAccounts = await listAccounts(accessToken);
  for (const a of apiAccounts) {
    const localId = db.upsertAccount({
      enrollmentId: enrollmentRow.id,
      tellerAccountId: a.id,
      name: a.name,
      type: a.type,
      subtype: a.subtype,
      lastFour: a.last_four,
    });
    // Balances are best-effort: a failure here must not abort the transaction sync.
    try {
      const bal = await listBalances(accessToken, a.id);
      db.upsertBalance({ accountId: localId, ledger: bal?.ledger, available: bal?.available });
      if (a.type === "credit" && bal?.ledger != null && bal?.available != null) {
        const hint = (parseFloat(bal.ledger) + parseFloat(bal.available)).toFixed(2);
        db.upsertCardLimitHint({ accountId: localId, tellerHint: hint });
      }
    } catch (err) {
      console.error(`balance fetch failed for account ${a.id}:`, err.message);
    }
  }
```
Note: `db.upsertAccount` already returns the local row id (it has a RETURNING id). This change captures it as `localId`.

- [ ] **Step 4: Confirm sync tests still pass**

Run: `npm test`
Expected: 13 pass. (The sync unit tests test `reconcile`, not `syncEnrollment`, so they are unaffected.)

- [ ] **Step 5: Commit**

```bash
git add src/teller.js src/sync.js
git commit -m "feat: fetch and store account balances during sync, derive credit limit hint"
```

---

## Task 3: Aggregation logic — summarize + utilization (TDD, aggregate.js)

**Files:**
- Create: `src/aggregate.js`
- Test: `test/aggregate.test.js`

This holds the Sign Logic as PURE functions over plain rows, so it is unit-testable and reusable by endpoints. Write tests first.

- [ ] **Step 1: Write failing tests — `test/aggregate.test.js`**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize, utilization } from "../src/aggregate.js";

// row shape: { amount, teller_category, account_type, account_name }
const row = (amount, account_type, teller_category = "general", account_name = "Acct") =>
  ({ amount, account_type, teller_category, account_name });

test("depository: positive=income, negative=spending", () => {
  const s = summarize([
    row("100.00", "depository", "income"),   // income
    row("-30.00", "depository", "dining"),    // spending 30
    row("-20.00", "depository", "groceries"), // spending 20
  ]);
  assert.equal(s.income, 100);
  assert.equal(s.spending, 50);
  assert.equal(s.net, 50);
});

test("credit: positive=spending, negative=payment (excluded)", () => {
  const s = summarize([
    row("40.00", "credit", "dining"),   // spending 40 (a charge)
    row("-200.00", "credit", "general"), // payment — excluded from both
  ]);
  assert.equal(s.income, 0);
  assert.equal(s.spending, 40);
  assert.equal(s.net, -40);
});

test("mixed accounts net correctly", () => {
  const s = summarize([
    row("2000.00", "depository", "income"), // income 2000
    row("-500.00", "depository", "rent"),    // spending 500
    row("120.00", "credit", "shopping"),     // spending 120
    row("-120.00", "credit", "general"),     // payment excluded
  ]);
  assert.equal(s.income, 2000);
  assert.equal(s.spending, 620);
  assert.equal(s.net, 1380);
});

test("byCategory sums spending per category (income excluded)", () => {
  const s = summarize([
    row("-30.00", "depository", "dining"),
    row("-10.00", "depository", "dining"),
    row("25.00", "credit", "dining"),
    row("100.00", "depository", "income"),
  ]);
  const dining = s.byCategory.find((c) => c.category === "dining");
  assert.equal(dining.total, 65); // 30 + 10 + 25
  assert.ok(!s.byCategory.find((c) => c.category === "income"));
});

test("byAccount reports per-account income/spending/net", () => {
  const s = summarize([
    row("100.00", "depository", "income", "Checking"),
    row("-40.00", "depository", "dining", "Checking"),
    row("60.00", "credit", "shopping", "Card"),
  ]);
  const chk = s.byAccount.find((a) => a.accountName === "Checking");
  const card = s.byAccount.find((a) => a.accountName === "Card");
  assert.equal(chk.income, 100);
  assert.equal(chk.spending, 40);
  assert.equal(chk.net, 60);
  assert.equal(card.spending, 60);
  assert.equal(card.net, -60);
});

test("utilization: manual limit wins over hint; pct computed; null limit -> none", () => {
  const u = utilization([
    { account_id: 1, account_name: "Card A", last_four: "1111", ledger: "500.00", manual_limit: "5000.00", teller_hint: "4000.00" },
    { account_id: 2, account_name: "Card B", last_four: "2222", ledger: "300.00", manual_limit: null, teller_hint: "3000.00" },
    { account_id: 3, account_name: "Card C", last_four: "3333", ledger: "100.00", manual_limit: null, teller_hint: null },
  ]);
  const a = u.cards.find((c) => c.accountId === 1);
  const b = u.cards.find((c) => c.accountId === 2);
  const c = u.cards.find((c) => c.accountId === 3);
  assert.equal(a.limit, 5000);
  assert.equal(a.limitSource, "manual");
  assert.equal(a.pct, 10); // 500/5000
  assert.equal(b.limit, 3000);
  assert.equal(b.limitSource, "hint");
  assert.equal(b.pct, 10); // 300/3000
  assert.equal(c.limit, null);
  assert.equal(c.limitSource, "none");
  assert.equal(c.pct, null);
  // overall uses only cards with a limit: balance 800 / limit 8000 = 10%
  assert.equal(u.overall.balance, 800);
  assert.equal(u.overall.limit, 8000);
  assert.equal(u.overall.pct, 10);
});

test("utilization: ledger uses absolute value (credit balances may be signed)", () => {
  const u = utilization([
    { account_id: 1, account_name: "C", last_four: "1", ledger: "-500.00", manual_limit: "5000.00", teller_hint: null },
  ]);
  assert.equal(u.cards[0].balance, 500);
});
```

- [ ] **Step 2: Run tests, confirm they fail**

Run: `node --test test/aggregate.test.js`
Expected: FAIL — `../src/aggregate.js` missing. Report the failure.

- [ ] **Step 3: Implement `src/aggregate.js`**

```js
// Pure aggregation implementing the Sign Logic (see spec). No I/O.

const round2 = (n) => Math.round(n * 100) / 100;

// Classify one row into income / spending / payment (excluded) contributions.
// Returns { income, spending } numeric deltas for this row.
function classify(row) {
  const amt = parseFloat(row.amount);
  if (!Number.isFinite(amt)) return { income: 0, spending: 0 };
  if (row.account_type === "credit") {
    // positive = charge (spending); negative = payment/credit (excluded)
    return amt > 0 ? { income: 0, spending: amt } : { income: 0, spending: 0 };
  }
  // depository (and anything non-credit): positive = income; negative = spending
  return amt >= 0 ? { income: amt, spending: 0 } : { income: 0, spending: -amt };
}

// rows: [{ amount, teller_category, account_type, account_name }]
export function summarize(rows) {
  let income = 0;
  let spending = 0;
  const catMap = new Map();      // category -> spending total
  const acctMap = new Map();     // accountName -> { income, spending }

  for (const r of rows) {
    const { income: ri, spending: rs } = classify(r);
    income += ri;
    spending += rs;

    if (rs > 0) {
      const cat = r.teller_category || "uncategorized";
      catMap.set(cat, (catMap.get(cat) || 0) + rs);
    }
    const an = r.account_name || "Unknown";
    const cur = acctMap.get(an) || { income: 0, spending: 0 };
    cur.income += ri;
    cur.spending += rs;
    acctMap.set(an, cur);
  }

  const byCategory = [...catMap.entries()]
    .map(([category, total]) => ({ category, total: round2(total) }))
    .sort((a, b) => b.total - a.total);

  const byAccount = [...acctMap.entries()]
    .map(([accountName, v]) => ({
      accountName,
      income: round2(v.income),
      spending: round2(v.spending),
      net: round2(v.income - v.spending),
    }))
    .sort((a, b) => a.accountName.localeCompare(b.accountName));

  return {
    income: round2(income),
    spending: round2(spending),
    net: round2(income - spending),
    byCategory,
    byAccount,
  };
}

// cards: [{ account_id, account_name, last_four, ledger, manual_limit, teller_hint }]
export function utilization(cards) {
  const out = cards.map((c) => {
    const balance = c.ledger != null ? Math.abs(parseFloat(c.ledger)) : 0;
    let limit = null;
    let limitSource = "none";
    if (c.manual_limit != null) {
      limit = parseFloat(c.manual_limit);
      limitSource = "manual";
    } else if (c.teller_hint != null) {
      limit = parseFloat(c.teller_hint);
      limitSource = "hint";
    }
    const pct = limit && limit > 0 ? round2((balance / limit) * 100) : null;
    return {
      accountId: c.account_id,
      accountName: c.account_name,
      lastFour: c.last_four ?? null,
      balance: round2(balance),
      limit: limit != null ? round2(limit) : null,
      limitSource,
      pct,
    };
  });

  const withLimit = out.filter((c) => c.limit != null && c.limit > 0);
  const totBal = withLimit.reduce((s, c) => s + c.balance, 0);
  const totLim = withLimit.reduce((s, c) => s + c.limit, 0);
  const overall = {
    balance: round2(totBal),
    limit: round2(totLim),
    pct: totLim > 0 ? round2((totBal / totLim) * 100) : null,
  };

  return { cards: out, overall };
}
```

- [ ] **Step 4: Run tests, confirm pass**

Run: `node --test test/aggregate.test.js`
Expected: PASS — 7 tests.

- [ ] **Step 5: Full suite**

Run: `npm test`
Expected: 20 pass (13 existing + 7 new), 0 fail.

- [ ] **Step 6: Commit**

```bash
git add src/aggregate.js test/aggregate.test.js
git commit -m "feat: pure summarize and utilization aggregation with account-type sign logic"
```

---

## Task 4: Aggregation endpoints (server.js)

**Files:**
- Modify: `src/server.js`

- [ ] **Step 1: Add imports + routes**

In `src/server.js`, the existing import block has:
```js
import { syncEnrollment } from "./sync.js";
```
Add after it:
```js
import { summarize, utilization } from "./aggregate.js";
```

Then find the `/config.json` route:
```js
  app.get("/config.json", (_req, res) => {
    res.json({ tellerAppId: config.tellerAppId, tellerEnv: config.tellerEnv });
  });
```
Insert these routes BEFORE it (all behind `requireSecret`):
```js
  app.get("/summary", requireSecret, (req, res) => {
    const month = req.query.month;
    if (month && !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: "month must be YYYY-MM" });
    }
    const months = db.listMonths();
    const target = month || months[0] || new Date().toISOString().slice(0, 7);
    const rows = db.listMonthRowsWithType(target);
    const s = summarize(rows);
    res.json({ month: target, months, ...s });
  });

  app.get("/utilization", requireSecret, (_req, res) => {
    const cards = db.listCreditCardsWithBalances();
    res.json(utilization(cards));
  });

  app.post("/card-limits", requireSecret, (req, res) => {
    const { accountId, limit } = req.body || {};
    if (accountId == null || limit == null || isNaN(parseFloat(limit))) {
      return res.status(400).json({ error: "accountId and numeric limit required" });
    }
    db.setManualCardLimit({ accountId, manualLimit: String(limit) });
    res.json(utilization(db.listCreditCardsWithBalances()));
  });

  app.post("/balances/refresh", requireSecret, async (_req, res) => {
    const enrollments = db.listActiveEnrollments();
    let refreshed = 0;
    for (const enr of enrollments) {
      try {
        await syncEnrollment(enr); // re-runs accounts+balances+tx; idempotent
        refreshed++;
      } catch (err) {
        console.error("refresh failed for enrollment", enr.id, err.message);
      }
    }
    res.json({ ok: true, enrollmentsRefreshed: refreshed });
  });
```

- [ ] **Step 2: Boot + probe the new endpoints**

Run:
```bash
TOKEN_ENC_KEY=$(openssl rand -hex 32) API_SHARED_SECRET=sek DATABASE_PATH=./data/srv.db PORT=4061 node src/index.js &
SRV=$!; sleep 1
echo "summary unauth (401):"; curl -s -o /dev/null -w "%{http_code}\n" http://localhost:4061/summary
echo "summary auth (200, empty):"; curl -s -H "Authorization: Bearer sek" http://localhost:4061/summary
echo "summary bad month (400):"; curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer sek" "http://localhost:4061/summary?month=2026-5"
echo "utilization auth (200):"; curl -s -H "Authorization: Bearer sek" http://localhost:4061/utilization
echo "card-limits bad body (400):"; curl -s -o /dev/null -w "%{http_code}\n" -X POST -H "Authorization: Bearer sek" -H "Content-Type: application/json" -d '{}' http://localhost:4061/card-limits
kill $SRV 2>/dev/null; rm -f ./data/srv.db*
```
Expected: 401; then `{"month":...,"months":[],"income":0,"spending":0,"net":0,"byCategory":[],"byAccount":[]}`; then 400; then `{"cards":[],"overall":{"balance":0,"limit":0,"pct":null}}`; then 400.

> If curl is unavailable/blocked in the environment, use an equivalent Node `fetch` probe against the same URLs; the expected statuses/bodies are identical.

- [ ] **Step 3: Full suite**

Run: `npm test`
Expected: 20 pass.

- [ ] **Step 4: Commit**

```bash
git add src/server.js
git commit -m "feat: summary, utilization, card-limits, and balances refresh endpoints"
```

---

## Task 5: Frontend scaffold (Vite + proxy + secret + api)

**Files:**
- Create: `frontend/package.json`, `frontend/vite.config.js`, `frontend/index.html`
- Create: `frontend/src/main.jsx`, `frontend/src/api.js`, `frontend/src/secret.js`, `frontend/src/lib/format.js`
- Create: `frontend/src/App.jsx` (minimal shell for this task), `frontend/src/components/SecretGate.jsx`
- Modify: `.gitignore` (ensure `frontend/node_modules/` and `frontend/dist/` ignored — covered by root `node_modules/` only for root; add explicit lines)

- [ ] **Step 1: `frontend/package.json`**

```json
{
  "name": "finance-frontend",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "chart.js": "^4.4.0",
    "react-chartjs-2": "^5.2.0"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.3.0",
    "vite": "^5.4.0"
  }
}
```

- [ ] **Step 2: `frontend/vite.config.js`** (proxy `/api` → backend, strip prefix)

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:4000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
```

- [ ] **Step 3: `frontend/index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Finance Dashboard</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

- [ ] **Step 4: `frontend/src/secret.js`**

```js
const KEY = "apiSecret";
export const getSecret = () => sessionStorage.getItem(KEY) || "";
export const setSecret = (v) => sessionStorage.setItem(KEY, (v || "").trim());
export const clearSecret = () => sessionStorage.removeItem(KEY);
```

- [ ] **Step 5: `frontend/src/api.js`** (Bearer + /api base; throws on !ok; 401 clears secret)

```js
import { getSecret, clearSecret } from "./secret.js";

async function request(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + getSecret(),
      ...(opts.headers || {}),
    },
  });
  if (res.status === 401) {
    clearSecret();
    throw new Error("unauthorized");
  }
  if (!res.ok) throw new Error((await res.text()) || String(res.status));
  return res.json();
}

export const getSummary = (month) =>
  request(`/summary${month ? `?month=${month}` : ""}`);
export const getTransactions = (month) =>
  request(`/transactions${month ? `?month=${month}` : ""}`);
export const getUtilization = () => request(`/utilization`);
export const saveCardLimit = (accountId, limit) =>
  request(`/card-limits`, { method: "POST", body: JSON.stringify({ accountId, limit }) });
export const refreshBalances = () =>
  request(`/balances/refresh`, { method: "POST" });
```

- [ ] **Step 6: `frontend/src/lib/format.js`**

```js
export const money = (n) =>
  (Number(n) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
export const pct = (n) => (n == null ? "—" : `${Number(n).toFixed(1)}%`);
```

- [ ] **Step 7: `frontend/src/components/SecretGate.jsx`**

```jsx
import { useState } from "react";
import { getSecret, setSecret } from "../secret.js";

export default function SecretGate({ children }) {
  const [has, setHas] = useState(!!getSecret());
  const [val, setVal] = useState("");
  if (has) return children;
  return (
    <div style={{ maxWidth: 420, margin: "4rem auto", fontFamily: "system-ui" }}>
      <h2>Enter API secret</h2>
      <p style={{ color: "#666" }}>Your backend API_SHARED_SECRET. Stored for this session only.</p>
      <input
        type="password"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        style={{ width: "100%", padding: ".6rem", fontSize: "1rem" }}
        placeholder="API_SHARED_SECRET"
      />
      <button
        style={{ marginTop: ".75rem", padding: ".6rem 1rem" }}
        onClick={() => { setSecret(val); setHas(!!val.trim()); }}
      >
        Save
      </button>
    </div>
  );
}
```

- [ ] **Step 8: `frontend/src/App.jsx`** (minimal shell — tabs filled in Task 6)

```jsx
import SecretGate from "./components/SecretGate.jsx";

export default function App() {
  return (
    <SecretGate>
      <div style={{ fontFamily: "system-ui", maxWidth: 960, margin: "0 auto", padding: "1rem" }}>
        <h1 style={{ fontSize: "1.4rem" }}>Finance Dashboard</h1>
        <p style={{ color: "#666" }}>Scaffold ready. Tabs added next.</p>
      </div>
    </SecretGate>
  );
}
```

- [ ] **Step 9: `frontend/src/main.jsx`**

```jsx
import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
```

- [ ] **Step 10: Update `.gitignore`**

Add these lines to the root `.gitignore` (if not already covered):
```
frontend/node_modules/
frontend/dist/
```

- [ ] **Step 11: Install + build check**

Run:
```bash
cd frontend && npm install && npm run build && cd ..
```
Expected: install succeeds; `vite build` produces `frontend/dist/` with no errors. (Build proves the React/Vite/Chart.js toolchain is wired even before charts are used.)

- [ ] **Step 12: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/vite.config.js frontend/index.html frontend/src .gitignore
git commit -m "feat: Vite React scaffold with api client, secret gate, and dev proxy"
```

---

## Task 6: Three tabs + charts

**Files:**
- Modify: `frontend/src/App.jsx`
- Create: `frontend/src/components/MonthSwitcher.jsx`, `StatCard.jsx`, `CategoryChart.jsx`, `CategoryBars.jsx`, `AccountNets.jsx`, `TransactionFeed.jsx`, `UtilizationCard.jsx`
- Create: `frontend/src/tabs/OverviewTab.jsx`, `SpendingTab.jsx`, `CardsTab.jsx`

- [ ] **Step 1: `StatCard.jsx`**

```jsx
import { money } from "../lib/format.js";

export default function StatCard({ label, value, accent }) {
  return (
    <div style={{ border: "1px solid #eee", borderRadius: 10, padding: "1rem 1.25rem", minWidth: 160 }}>
      <div style={{ color: "#666", fontSize: ".85rem" }}>{label}</div>
      <div style={{ fontSize: "1.8rem", fontWeight: 700, color: accent || "#111" }}>{money(value)}</div>
    </div>
  );
}
```

- [ ] **Step 2: `MonthSwitcher.jsx`**

```jsx
export default function MonthSwitcher({ months, value, onChange }) {
  if (!months || months.length === 0) return null;
  const idx = months.indexOf(value);
  const go = (delta) => {
    const next = months[idx + delta];
    if (next) onChange(next);
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: ".75rem", margin: "1rem 0" }}>
      <button onClick={() => go(1)} disabled={idx >= months.length - 1}>←</button>
      <strong>{value}</strong>
      <button onClick={() => go(-1)} disabled={idx <= 0}>→</button>
    </div>
  );
}
```
Note: `months` is newest-first (from `/summary`). `idx+1` is the older month (←), `idx-1` the newer (→).

- [ ] **Step 3: `CategoryChart.jsx`** (Chart.js donut)

```jsx
import { Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from "chart.js";
ChartJS.register(ArcElement, Tooltip, Legend);

const PALETTE = ["#4e79a7","#f28e2b","#e15759","#76b7b2","#59a14f","#edc948","#b07aa1","#ff9da7","#9c755f","#bab0ac"];

export default function CategoryChart({ byCategory }) {
  if (!byCategory || byCategory.length === 0) return <p style={{ color: "#666" }}>No spending this month.</p>;
  const data = {
    labels: byCategory.map((c) => c.category),
    datasets: [{ data: byCategory.map((c) => c.total), backgroundColor: byCategory.map((_, i) => PALETTE[i % PALETTE.length]) }],
  };
  return <div style={{ maxWidth: 340 }}><Doughnut data={data} /></div>;
}
```

- [ ] **Step 4: `CategoryBars.jsx`**

```jsx
import { money } from "../lib/format.js";

export default function CategoryBars({ byCategory }) {
  if (!byCategory || byCategory.length === 0) return null;
  const max = Math.max(...byCategory.map((c) => c.total), 1);
  return (
    <div style={{ marginTop: "1rem" }}>
      {byCategory.map((c) => (
        <div key={c.category} style={{ margin: ".4rem 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".85rem" }}>
            <span>{c.category}</span><span>{money(c.total)}</span>
          </div>
          <div style={{ background: "#eee", borderRadius: 4, height: 8 }}>
            <div style={{ width: `${(c.total / max) * 100}%`, background: "#4e79a7", height: 8, borderRadius: 4 }} />
          </div>
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 5: `AccountNets.jsx`**

```jsx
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
```

- [ ] **Step 6: `TransactionFeed.jsx`**

```jsx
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
```

- [ ] **Step 7: `UtilizationCard.jsx`** (color cue + inline limit edit)

```jsx
import { useState } from "react";
import { money, pct } from "../lib/format.js";

function color(p) {
  if (p == null) return "#999";
  if (p > 50) return "#e15759";
  if (p >= 30) return "#f28e2b";
  return "#59a14f";
}

export default function UtilizationCard({ card, onSaveLimit }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(card.limit ?? "");
  return (
    <div style={{ border: "1px solid #eee", borderRadius: 10, padding: "1rem", marginBottom: ".75rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>{card.accountName} {card.lastFour ? `••${card.lastFour}` : ""}</strong>
        <span style={{ color: color(card.pct), fontWeight: 700 }}>{pct(card.pct)}</span>
      </div>
      <div style={{ background: "#eee", borderRadius: 5, height: 10, margin: ".5rem 0" }}>
        <div style={{ width: `${Math.min(card.pct ?? 0, 100)}%`, background: color(card.pct), height: 10, borderRadius: 5 }} />
      </div>
      <div style={{ color: "#666", fontSize: ".85rem" }}>
        {money(card.balance)} of {card.limit != null ? money(card.limit) : "no limit"} ({card.limitSource})
      </div>
      {editing ? (
        <div style={{ marginTop: ".5rem" }}>
          <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="limit" style={{ padding: ".4rem" }} />
          <button onClick={() => { onSaveLimit(card.accountId, val); setEditing(false); }}>Save</button>
        </div>
      ) : (
        <button style={{ marginTop: ".5rem" }} onClick={() => setEditing(true)}>
          {card.limit != null ? "Edit limit" : "Set a limit"}
        </button>
      )}
    </div>
  );
}
```

- [ ] **Step 8: `OverviewTab.jsx`**

```jsx
import StatCard from "../components/StatCard.jsx";
import MonthSwitcher from "../components/MonthSwitcher.jsx";

export default function OverviewTab({ summary, onMonth }) {
  if (!summary) return <p>Loading…</p>;
  return (
    <div>
      <MonthSwitcher months={summary.months} value={summary.month} onChange={onMonth} />
      <div style={{ margin: "1rem 0" }}>
        <div style={{ color: "#666" }}>Net this month</div>
        <div style={{ fontSize: "2.6rem", fontWeight: 800, color: summary.net < 0 ? "#e15759" : "#59a14f" }}>
          {summary.net < 0 ? "−" : ""}${Math.abs(summary.net).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
      </div>
      <div style={{ display: "flex", gap: "1rem" }}>
        <StatCard label="Income" value={summary.income} accent="#59a14f" />
        <StatCard label="Spending" value={summary.spending} accent="#e15759" />
      </div>
      <p style={{ color: "#999", fontSize: ".8rem", marginTop: "1.5rem" }}>
        Note: figures use sandbox data and are uncalibrated until real banks are connected.
      </p>
    </div>
  );
}
```

- [ ] **Step 9: `SpendingTab.jsx`**

```jsx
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
```

- [ ] **Step 10: `CardsTab.jsx`**

```jsx
import UtilizationCard from "../components/UtilizationCard.jsx";
import { money, pct } from "../lib/format.js";

export default function CardsTab({ util, onSaveLimit, onRefresh }) {
  if (!util) return <p>Loading…</p>;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ fontSize: "1.1rem" }}>Credit utilization</h2>
        <button onClick={onRefresh}>Refresh balances</button>
      </div>
      {util.cards.length === 0 ? (
        <p style={{ color: "#666" }}>No credit cards connected.</p>
      ) : (
        <>
          <div style={{ margin: "1rem 0", padding: "1rem", border: "1px solid #eee", borderRadius: 10 }}>
            <div style={{ color: "#666" }}>Overall</div>
            <div style={{ fontSize: "1.8rem", fontWeight: 700 }}>{pct(util.overall.pct)}</div>
            <div style={{ color: "#666", fontSize: ".85rem" }}>{money(util.overall.balance)} of {money(util.overall.limit)}</div>
          </div>
          {util.cards.map((c) => (
            <UtilizationCard key={c.accountId} card={c} onSaveLimit={onSaveLimit} />
          ))}
        </>
      )}
      <p style={{ color: "#999", fontSize: ".8rem", marginTop: "1rem" }}>
        Sandbox balances are randomized; utilization calibrates with real cards.
      </p>
    </div>
  );
}
```

- [ ] **Step 11: Replace `App.jsx` with the full tabbed app**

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
```

- [ ] **Step 12: Build the frontend (compile check)**

Run: `cd frontend && npm run build && cd ..`
Expected: `vite build` succeeds, `frontend/dist/` produced, no errors.

- [ ] **Step 13: Manual end-to-end check (with backend running)**

Ensure the backend is running on :4000 (with the synced sandbox data and your real `.env` secret). Then:
```bash
cd frontend && npm run dev
```
Open `http://localhost:5173`. Enter the API secret. Verify:
- Overview shows a Net figure, Income/Spending cards, month switcher stepping Feb→May.
- Spending shows the donut + category bars + per-account nets + transaction feed for the selected month.
- Cards shows the Platinum Card utilization (a percent against the hint/limit), an overall figure, and "Set/Edit limit" works (saving updates the percent).
Report what renders. (Numbers are sandbox-randomized; correctness of *layout and wiring* is what's validated here.)

- [ ] **Step 14: Commit**

```bash
git add frontend/src
git commit -m "feat: Overview, Spending, and Cards tabs with charts and utilization"
```

---

## Self-Review Checklist (run after implementation)
- `/summary` returns income/spending/net/byCategory/byAccount/months — used by Overview + Spending. ✓ Task 4
- Sign Logic branches on account type — Task 3 tests cover depository + credit + payment exclusion. ✓
- Utilization manual-vs-hint precedence, null-limit, overall rollup — Task 3 tests. ✓
- Balances fetched in sync + manual refresh endpoint. ✓ Tasks 2, 4
- Card limit entry/override persists. ✓ Tasks 1, 4, 6
- Frontend uses /api proxy + Bearer secret; all aggregation server-side (iOS-ready). ✓ Tasks 5, 6
- Existing 13 tests still pass after every backend task. ✓ Steps in Tasks 1-4

## Deferred (not in this plan)
- Budgets/alerts, category overrides, multi-month trend charts, SwiftUI app, Fly.io deploy, double-counting reconciliation beyond the v1 exclusion rule.
```
