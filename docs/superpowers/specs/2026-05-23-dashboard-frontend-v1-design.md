# Observability Dashboard + Utilization — Frontend v1 Design

**Date:** 2026-05-23
**Status:** Approved for planning
**Builds on:** the working backend from `2026-05-23-finance-tracker-v1-design.md` (sandbox-validated, 327 transactions across 3 accounts).

## Goal

A React dashboard giving month-to-month observability over the user's accounts:
this month's **net** (income − spending) front and center, spending breakdowns by
category and account, and **credit card utilization**. Built against existing
sandbox data; income/spend and utilization numbers calibrate when real banks
connect (sandbox values are randomized and not meaningful).

## Locked Decisions

| Decision | Choice |
|----------|--------|
| Frontend stack | React + Vite SPA in `frontend/` |
| Charts | Chart.js via `react-chartjs-2` (donut + bar) |
| Dev wiring | Vite dev server proxies `/api/*` → `http://localhost:4000` |
| Secret handling | Same sessionStorage prompt pattern as `connect.html` (entered once, sent as `Authorization: Bearer`) |
| Primary view | This month's **Net**; current-month focus with month stepping |
| Income/spend split | By amount sign, **branched on account type** (see Sign Logic) |
| Credit limit source | Manual entry, with Teller-derived `ledger+available` as a hint/default |
| Balance refresh | On each sync + a manual refresh endpoint; stored in a `balances` table |
| Utilization view | Per-card + overall |
| Backend changes | Read-only aggregation endpoints + 2 new tables; existing endpoints untouched |

## Critical: Sign Logic (verified against sandbox account-type distribution)

Teller signs `amount` as a string. The convention is **opposite** for credit vs
depository accounts. Verified in sandbox: Platinum Card (credit) is 104 positive /
10 negative; Checking & Savings (depository) are ~90% negative. A naive
"positive = income" rule would misclassify every credit-card purchase as income.

Classification per transaction, using its account's `type`:

| Account type | `amount > 0` | `amount < 0` |
|--------------|--------------|--------------|
| `depository` (checking/savings) | **income** (money in) | **spending** |
| `credit` (card) | **spending** (a charge) | **payment/credit** (excluded from both) |

**Month aggregates:**
- `income`  = Σ positive depository amounts
- `spending` = Σ |negative depository amounts| + Σ positive credit amounts
- `net` = income − spending

Credit-card negative amounts (card payments, refunds) are tagged `payment` and
**excluded from both income and spending** in v1 to avoid double-counting the same
purchase (it already counted as spending on the card). This is a deliberate v1
simplification, flagged for real-data calibration.

`/transactions` does not currently expose account `type`; the backend must join
`accounts.type` into the summary aggregation and classification.

## Architecture

```
frontend/ (React + Vite + react-chartjs-2; sessionStorage secret)
   │  dev: vite proxies /api/* → http://localhost:4000
   │  Authorization: Bearer <secret>
   ▼
Express backend (:4000) — auth unchanged; NEW read endpoints + 2 tables
   ├─ GET  /transactions?month=YYYY-MM   (existing)
   ├─ GET  /summary?month=YYYY-MM        (NEW)
   ├─ GET  /utilization                  (NEW)
   ├─ POST /card-limits                  (NEW)
   └─ POST /balances/refresh             (NEW)
   ▼
SQLite (+ balances, + card_limits)
```

Backend `/api` prefix: the Vite proxy strips nothing; the new+existing endpoints
are reachable at the same paths. The proxy maps `/api/summary` → `/summary` (proxy
`rewrite` drops the `/api` prefix). Frontend always calls `/api/...`.

## Backend Changes

### New tables (added to `src/db.js` migrate())
```
balances
  id INTEGER PK
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
  ledger TEXT            -- signed string, Teller convention
  available TEXT         -- signed string, nullable
  fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
  UNIQUE(account_id)     -- one current balance row per account, upserted

card_limits
  id INTEGER PK
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
  manual_limit TEXT      -- user-entered limit, nullable
  teller_hint TEXT       -- derived ledger+available estimate at last fetch, nullable
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  UNIQUE(account_id)
```

### Teller client (`src/teller.js`)
Add `listBalances(accessToken, accountId)` → GET `/accounts/:id/balances`
(returns `{ ledger, available, ... }`). mTLS path is shared with existing calls.

### Sync (`src/sync.js`)
In `syncEnrollment`, after upserting each account, fetch its balance via
`listBalances` and upsert into `balances`. For `credit` accounts, compute a
`teller_hint` = `ledger + available` (best-effort; may be null if available is
null) and upsert into `card_limits.teller_hint` without touching `manual_limit`.
Balance/limit-hint failures are non-fatal (log, continue) — transactions are the
primary product.

### New endpoints (`src/server.js`, all behind `requireSecret` except none new public)
- `GET /summary?month=YYYY-MM` → `{ month, income, spending, net, byCategory:[{category,total}], byAccount:[{accountName,type,net,income,spending}], months:[...] }`. Aggregates server-side using the Sign Logic with a JOIN to `accounts.type`. `months` is the distinct `substr(date,1,7)` list for the switcher. Validates `month` as `YYYY-MM`.
- `GET /utilization` → `{ overall:{balance,limit,pct}, cards:[{accountId,accountName,lastFour,balance,limit,limitSource:'manual'|'hint'|'none',pct}] }`. Only `credit` accounts. `balance` from `balances.ledger` (absolute value). `limit` = `manual_limit` ?? `teller_hint`. `pct` = balance/limit (null if no limit). `overall` sums balances and limits across cards that have a limit.
- `POST /card-limits` body `{ accountId, limit }` → upsert `card_limits.manual_limit`. Returns the updated utilization for that card.
- `POST /balances/refresh` → re-run balance fetch for all active enrollments; returns count refreshed.

## Frontend Structure (`frontend/`)

```
frontend/
  index.html
  vite.config.js          # proxy /api → :4000
  package.json
  src/
    main.jsx
    App.jsx               # tab shell + month context + secret gate
    api.js                # fetch wrapper: injects Bearer secret, /api base, throws on !ok
    secret.js             # sessionStorage get/set + prompt component
    lib/format.js         # currency + percent formatting
    components/
      SecretGate.jsx      # if no secret, show input+save; else render children
      MonthSwitcher.jsx   # ← month → ; bound to months list from /summary
      StatCard.jsx        # labeled big number (Net / Income / Spending)
      CategoryChart.jsx   # Chart.js donut of byCategory
      CategoryBars.jsx    # ranked horizontal bars of byCategory
      AccountNets.jsx     # per-account net list
      TransactionFeed.jsx # month txns grouped by day
      UtilizationCard.jsx # one card: balance/limit/pct + color cue + limit edit
    tabs/
      OverviewTab.jsx     # Net big + Income/Spending StatCards + MonthSwitcher
      SpendingTab.jsx     # CategoryChart + CategoryBars + AccountNets + TransactionFeed
      CardsTab.jsx        # UtilizationCard per credit account + overall + refresh button
```

### Tabs
1. **Overview** — big **Net** for the selected month, Income & Spending `StatCard`s,
   `MonthSwitcher`. Data from `/api/summary`.
2. **Spending** — `CategoryChart` (donut) + `CategoryBars` (ranked) + `AccountNets`
   + `TransactionFeed` (from `/api/transactions?month=`). Same selected month.
3. **Cards** — `UtilizationCard` per credit account (balance, limit, % used; green
   <30%, amber 30–50%, red >50%), inline limit entry/override (`POST /api/card-limits`),
   an **overall** utilization figure, and a **Refresh balances** button
   (`POST /api/balances/refresh`). Data from `/api/utilization`.

### Shared behavior
- **SecretGate** wraps the app: no secret → prompt; on save → sessionStorage, render tabs.
- **Month context**: selected month shared across Overview/Spending; defaults to the
  latest month in the `months` list (current month once live).
- **api.js**: every call prefixes `/api`, adds `Authorization: Bearer <secret>`,
  throws on non-OK with the response text (surfaced as an inline error banner).

## Error Handling
- Missing/invalid secret → SecretGate prompt (and any 401 mid-session re-shows it).
- Empty month (no transactions) → views show zeroes / "No transactions" rather than errors.
- No credit accounts → Cards tab shows an empty-state message.
- Card with no limit → utilization shows "Set a limit" instead of a percent.
- Balance/limit endpoints failing → inline banner; the rest of the dashboard still renders.
- Sandbox-data disclaimer: a small persistent note on Overview that figures are
  sandbox/uncalibrated until real banks connect (removable later).

## Testing
- Backend: unit-test the `/summary` aggregation Sign Logic against fixture
  transactions covering both account types (depository income/spend, credit
  charge/payment), confirming income/spending/net and the payment-exclusion rule.
  Unit-test utilization math (manual vs hint limit precedence, null-limit handling,
  overall rollup). These are pure functions over injected rows, like existing sync tests.
- Frontend: manual validation against sandbox data (layout, month switching, tab
  behavior, limit entry). No frontend test harness in v1.

## iOS-Readiness (design constraint, not v1 scope)

The user intends to eventually run this as a native iOS app. v1 is web (React),
but the architecture is chosen so an iOS client is cheap to add later — the iOS app
becomes *another thin client* of the same backend, with no business logic to
reimplement. Principles honored now:

- **All business logic is server-side.** Sign Logic, income/spend classification,
  category/account aggregation, and utilization math live in the backend
  (`/summary`, `/utilization`) — never in the React components. A SwiftUI app calls
  the same endpoints and renders the same JSON. This is the single most important
  decision for iOS reuse and is already reflected in the endpoint design.
- **Client-agnostic wire contract.** Auth is a `Bearer` token on every request and
  responses are plain JSON. Nothing about the contract assumes a browser. (The
  *mechanism* for holding the secret differs per client: web uses sessionStorage;
  an iOS app would use the Keychain — but the header it sends is identical.)
- **Keep response shapes stable and explicit.** `/summary` and `/utilization` return
  fully-formed, display-ready numbers (totals, percents) so neither a JS nor a Swift
  client needs to recompute. Avoid leaking SQL-row internals the web happens to use.
- **No web-only assumptions in endpoints.** No cookies, no server-rendered HTML in
  the data path, no CORS coupling that a native client can't satisfy. (Deploying for
  iOS later means HTTPS + the same Bearer auth; noted under deploy, out of v1 scope.)

What this does NOT mean for v1: no React Native, no shared-code framework, no
premature abstraction. We just keep the backend the source of truth and the API
clean. The SwiftUI app itself remains v2+.

## Out of Scope (v2+)
- Budgets, limits-as-targets, spend alerts (this is observability, not budgeting).
- Category overrides / custom categories.
- Trend charts across many months (revisit once more live months accumulate).
- The SwiftUI iPhone app.
- Double-counting reconciliation between card purchases and card payments beyond the
  v1 exclusion rule.
- Auth hardening / deploy concerns (covered when the dashboard ships to Fly.io).
