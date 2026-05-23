# Personal Finance Tracker — v1 Design

**Date:** 2026-05-23
**Status:** Approved for planning
**Scope:** v1 — Backend + see transactions. No categories, budgets, or iPhone app.

## Goal

Link a bank via Teller, sync posted transactions into a local SQLite database, and
view them. Validate the entire pipeline in Teller's sandbox first, then flip to
real banks (Amex, Chase, PNC, Discover). This is the "does this actually work"
milestone — the smallest end-to-end slice that proves the Teller integration.

## Locked Decisions

| Decision | Choice |
|----------|--------|
| Backend language | Node.js + Express |
| Hosting | Fly.io free tier (tiny VM + persistent volume for SQLite) |
| Database | SQLite (single file) |
| Banks (real, post-sandbox) | Amex, Chase, PNC, Discover |
| Pending transactions | **Posted only** — pending excluded from storage and totals |
| App ↔ backend auth | Single shared secret (static API key in `Authorization` header) |
| iOS this cut | **None.** Web Teller Connect page stands in for the app. SwiftUI/TellerKit is v2. |
| Teller environment | Sandbox first (Teller Bank), then `development` for real banks |
| Token encryption at rest | AES-256-GCM, key stored as a Fly.io secret (never in DB or git) |

## Architecture

```
Browser (local Teller Connect page: connect.html)
   │  user links bank → Teller returns accessToken + enrollmentId
   ▼
Express backend ──mTLS──► Teller API ──► your banks
   │                          ▲
   │  encrypts token, upserts tx
   ▼                          │
SQLite                  Teller webhook ──► POST /webhooks/teller
                        (transactions.processed → backend re-syncs)
```

The backend exists to hold the mTLS client cert and per-enrollment access tokens
securely — these must never live on a client. This is mandated by Teller's docs
("never embed your private key in a mobile app").

## Components

### 1. `db.js` — SQLite layer
Owns schema and all queries. Tables:

```
enrollments
  id INTEGER PK
  teller_enrollment_id TEXT UNIQUE
  access_token_encrypted BLOB        -- AES-256-GCM (iv + tag + ciphertext)
  institution_name TEXT
  status TEXT                        -- 'active' | 'disconnected'
  last_synced_at TEXT                -- ISO8601, nullable
  created_at TEXT

accounts
  id INTEGER PK
  enrollment_id INTEGER FK -> enrollments.id
  teller_account_id TEXT UNIQUE
  name TEXT
  type TEXT
  subtype TEXT
  last_four TEXT

transactions
  id INTEGER PK
  account_id INTEGER FK -> accounts.id
  teller_tx_id TEXT UNIQUE
  date TEXT                          -- ISO8601 (YYYY-MM-DD)
  amount TEXT                        -- signed string, Teller convention preserved
  status TEXT                        -- always 'posted' in v1
  type TEXT                          -- e.g. card_payment, transfer, atm
  counterparty_name TEXT             -- cleaned merchant name
  teller_category TEXT               -- Teller's auto-category (stored, unused in v1)
  description TEXT
  raw_json TEXT                      -- full Teller payload, for v2 features
  created_at TEXT
  updated_at TEXT
```

`raw_json` preserves Teller's complete payload so v2 (categories, budgets) can
read fields we didn't model yet. Posted-only filter is applied at sync time:
pending transactions are never stored.

### 2. `teller.js` — Teller API client
Holds the mTLS cert + key (loaded from env/mounted secret at startup). Exposes:
- `listAccounts(token)`
- `listTransactions(token, accountId, fromDate)`

Auth = mTLS client certificate + per-enrollment access token sent as the HTTP
Basic auth username (empty password), per Teller's API.

### 3. `sync.js` — reconciliation logic
The one piece with real subtlety. On sync for an enrollment:
1. Compute `fromDate = last_synced_at - 10 days` (or 24 months back on first sync).
   The 10-day lookback catches transactions whose date shifts when moving from
   pending to posted (per Teller docs).
2. Fetch transactions per account from `fromDate`.
3. Keep only `status = 'posted'`.
4. Upsert by `teller_tx_id` (insert new, update existing).
5. Fallback dedupe: if a posted transaction has a new ID that can't match an
   existing one, match on `(account_id, amount, date ±3 days, counterparty_name)`
   to avoid duplicates from re-IDed postings.
6. On success, set `last_synced_at = now`. On failure, leave it unchanged so the
   next run retries the same window. Never partial-commit a sync.

### 4. `server.js` — Express endpoints
- `POST /enrollments` — receives `{accessToken, enrollmentId}` from the Connect
  page; encrypts and stores token; fetches + stores accounts; triggers first sync.
- `GET /transactions?month=YYYY-MM` — reads from DB (month optional; default
  current month).
- `POST /webhooks/teller` — handles `transactions.processed` (→ sync that
  enrollment) and `enrollment.disconnected` (→ set status='disconnected').
- `POST /sync/:enrollmentId` — manual sync trigger.
- `GET /` — serves `connect.html`.

All endpoints **except `/webhooks/teller`** require the shared secret in an
`Authorization` header. The webhook is authenticated by Teller's signature
instead.

### 5. `connect.html` — the link page
Loads Teller Connect JS. On success, POSTs `{accessToken, enrollmentId}` to
`/enrollments` with the shared secret, then renders the transaction list from
`GET /transactions`. This is the v1 stand-in for the iPhone app.

### 6. `crypto.js` — token encryption helper
`encrypt(plaintext)` / `decrypt(blob)` using AES-256-GCM. 32-byte key from
`TOKEN_ENC_KEY` env var (a Fly.io secret). Stored blob = `iv || authTag || ciphertext`.
Fails loud at startup if the key is missing or not 32 bytes.

## Data Flow (end to end)
1. Open `connect.html` → "Link bank" → Teller Connect → pick Teller Bank
   (sandbox) → returns `accessToken` + `enrollmentId`.
2. Page POSTs to `/enrollments` (with shared secret). Backend encrypts token,
   stores enrollment + accounts, runs first sync.
3. Sync calls Teller via mTLS, pulls posted transactions, upserts into SQLite.
4. Later, Teller fires `transactions.processed` → `/webhooks/teller` → re-sync.
5. `GET /transactions?month=2026-05` (or the HTML list) → see data.
6. Validated in sandbox → set `TELLER_ENV=development`, re-link real banks, same
   pipeline.

## Error Handling
- **mTLS / cert errors:** fatal at startup. Missing or invalid cert/key stops the
  server rather than failing silently later.
- **`enrollment.disconnected`:** mark enrollment `status='disconnected'`.
  `GET /transactions` still serves cached data. Reconnect UI is v2; the status
  flag lands now.
- **Sync failures** (flaky bank, esp. PNC): log, leave `last_synced_at` unchanged
  so the next run retries the same window. No partial commits.
- **Webhook signature:** verify Teller's signature so `/webhooks/teller` can't be
  forged.
- **Duplicate / replayed webhooks:** idempotent upsert makes replays harmless.

## Testing
`sync.js` reconciliation is the only logic warranting real tests, run against
fixture JSON (no live bank needed):
- pending→posted date shift handled by the 10-day lookback
- re-IDed posting caught by fallback dedupe
- posted-only filter excludes pending
- idempotent replay produces no duplicates

Everything else is validated manually via the sandbox Connect flow.

## Secrets / Config (env vars, all Fly secrets in prod)
- `TELLER_ENV` — `sandbox` | `development`
- `TELLER_APP_ID`
- `TELLER_CERT` / `TELLER_KEY` — mTLS client cert + private key (mounted, not in git)
- `TOKEN_ENC_KEY` — 32-byte AES key
- `API_SHARED_SECRET` — the app↔backend key
- `DATABASE_PATH` — SQLite file location (on the Fly persistent volume in prod)

## Out of Scope (deferred to v2)
- Categories and category override UI
- Budgets, monthly limits, progress bars, 80%/100% alerts
- Income vs. spending view
- SwiftUI / TellerKit iPhone app and any on-device logic
- Reconnect UI flow (status flag is recorded in v1, but no repair UX)
