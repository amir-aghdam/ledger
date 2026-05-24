# 💸 Ledger

> A self-hosted personal finance dashboard that pulls real bank data via [Teller](https://teller.io) and stores everything **locally** — no third-party analytics, no data selling, no subscriptions.

![Overview tab](assets/overview.png)

---

## Why

Every personal finance app — Mint, YNAB, Copilot — makes money from your transaction data. This project cuts the intermediary: your bank data flows from Teller directly to a SQLite file on your machine (or your own server). Nothing else sees it.

---

## Features

| | |
|---|---|
| 🏦 **Multi-bank sync** | Link checking, savings, and credit cards from 5,000+ institutions |
| 🔒 **Encrypted at rest** | Access tokens stored with AES-256-GCM; keys never leave your `.env` |
| 📊 **Spending overview** | Monthly income vs. spending hero card with budget ring |
| 🗂️ **Category breakdown** | Chart.js doughnut + per-category bars + transaction feed |
| 💳 **Debt tab** | Credit utilization ring + per-card breakdown with color-coded bars |
| 🎯 **Monthly targets** | Set a spending budget; see a ring fill in real time |
| 🔄 **Webhook sync** | Teller pushes new transactions automatically (optional) |
| 🚀 **Fly.io ready** | One-command deploy; ~$2/month on the smallest machine |

---

## Screenshots

| Overview | Spending | Debt |
|:---:|:---:|:---:|
| ![Overview](assets/overview.png) | ![Spending](assets/spending.png) | ![Debt](assets/debt.png) |

---

## Architecture

```
┌──────────────────────────────────────────────┐
│              Your Browser                    │
│         React Dashboard (Vite)               │
└───────────────────┬──────────────────────────┘
                    │ fetch() → localhost
┌───────────────────▼──────────────────────────┐
│         Node.js / Express Backend            │
│  ┌─────────────┐   ┌──────────────────────┐  │
│  │  SQLite DB   │   │   Teller API Client  │  │
│  │ (encrypted   │   │  (mTLS client cert)  │  │
│  │  tokens)     │   └──────────┬───────────┘  │
│  └─────────────┘              │               │
└──────────────────────────────┬┴───────────────┘
                               │ HTTPS + mTLS
                    ┌──────────▼──────────┐
                    │     Teller API      │
                    │  (bank connectors)  │
                    └─────────────────────┘
```

**Data flow:** Your bank → Teller API → your backend → your SQLite file. Nothing else.

---

## Tech Stack

| Layer | Tech |
|---|---|
| Backend | Node.js 20+, Express, better-sqlite3 |
| Frontend | React 18, Vite, Chart.js |
| Auth | Teller mTLS client certificates |
| Storage | SQLite (WAL mode) |
| Encryption | AES-256-GCM (Node.js `crypto`) |
| Deploy | Fly.io (optional) |

---

## Prerequisites

- **Node.js 20+**
- A **[Teller](https://teller.io) account** — free for sandbox/development
- mTLS client certificate from Teller (required for `development` / `production` environments; sandbox works without one)

---

## Local Setup

### 1. Clone and install

```bash
git clone https://github.com/your-username/ledger.git
cd ledger
npm install
cd frontend && npm install && cd ..
```

### 2. Configure environment

```bash
cp .env.example .env
```

Open `.env` and fill in:

```env
TELLER_ENV=sandbox              # sandbox | development | production
TELLER_APP_ID=app_xxx           # from teller.io dashboard

# mTLS certs — only required for development/production
TELLER_CERT_PATH=./certs/certificate.pem
TELLER_KEY_PATH=./certs/private_key.pem

# Generate: openssl rand -hex 32
TOKEN_ENC_KEY=<64 hex chars>

# Shared secret for the browser → backend auth
API_SHARED_SECRET=<64 hex chars>

# Optional — enables webhook sync from Teller
TELLER_WEBHOOK_SECRET=

DATABASE_PATH=./data/finance.db
PORT=4000
```

### 3. Build the frontend

```bash
cd frontend && npm run build && cd ..
```

### 4. Start the server

```bash
npm start
# → http://localhost:4000
```

### 5. Link your first bank

1. Open `http://localhost:4000`
2. Enter your `API_SHARED_SECRET` in the secret field and click **Save**
3. Click **Link a bank** — the Teller Connect modal will open
4. Authenticate with your bank; transactions sync automatically on success

![Teller Connect bank linking modal](assets/connect.png)

---

## Development Mode

Run backend and frontend dev servers concurrently with live reload:

```bash
# Terminal 1 — backend with file watching
npm run dev

# Terminal 2 — frontend dev server (proxies API calls to :4000)
cd frontend && npm run dev
# → http://localhost:5173
```

---

## Running Tests

```bash
npm test
```

Tests use Node's built-in test runner — no extra dependencies. Coverage includes:

- `aggregate.js` — sign logic, category/account groupings, utilization math
- `sync.js` — tx reconciliation, deduplication, fuzzy matching, idempotency
- `crypto.js` — AES-256-GCM round-trip, tamper detection, webhook signature verification

---

## Deploying to Fly.io

### 1. Create a Fly app and volume

```bash
fly launch --no-deploy
fly volumes create finance_data --region iad --size 1
```

### 2. Set secrets

```bash
fly secrets set \
  TOKEN_ENC_KEY=$(openssl rand -hex 32) \
  API_SHARED_SECRET=$(openssl rand -hex 32) \
  TELLER_APP_ID=app_xxx \
  TELLER_ENV=production
```

Upload your Teller mTLS certificate via Fly's secret files or mount them in the volume.

### 3. Deploy

```bash
fly deploy
```

Your dashboard is now live at `https://your-app.fly.dev`. Total cost: **~$2/month**.

---

## Project Structure

```
ledger/
├── src/
│   ├── index.js        # entry point — opens DB, starts server
│   ├── server.js       # Express routes + middleware
│   ├── db.js           # SQLite schema + all queries
│   ├── sync.js         # Teller sync orchestration + tx reconciliation
│   ├── teller.js       # Teller API client (mTLS via https.request)
│   ├── aggregate.js    # Pure aggregation — sign logic, utilization math
│   ├── crypto.js       # AES-256-GCM + webhook signature verification
│   └── config.js       # Env var validation and config object
├── frontend/
│   └── src/
│       ├── App.jsx             # Dashboard shell + data fetching
│       ├── tabs/
│       │   ├── OverviewTab.jsx
│       │   ├── SpendingTab.jsx
│       │   └── DebtTab.jsx
│       ├── components/         # DebtHero, DebtCard, BudgetRing, etc.
│       ├── styles/theme.css    # Glassmorphism design system
│       └── api.js              # Typed fetch wrappers
├── public/
│   └── connect.html    # Bank linking page (Teller Connect)
├── test/               # Node built-in test runner
└── .env.example
```

---

## API Reference

All endpoints require `Authorization: Bearer <API_SHARED_SECRET>`.

| Method | Path | Description |
|---|---|---|
| `POST` | `/enrollments` | Link a new bank (called by Connect page) |
| `POST` | `/sync/:enrollmentId` | Manually trigger a sync |
| `GET` | `/transactions?month=YYYY-MM` | List transactions |
| `GET` | `/summary?month=YYYY-MM` | Income / spending / category breakdown |
| `GET` | `/utilization` | Credit card balances + utilization |
| `POST` | `/card-limits` | Set a manual credit limit |
| `POST` | `/balances/refresh` | Refresh all balances |
| `GET` | `/target?month=YYYY-MM` | Get monthly spending target |
| `POST` | `/target` | Set monthly spending target |
| `POST` | `/webhooks/teller` | Teller webhook receiver (no auth, HMAC-verified) |

---

## Security Notes

- **`API_SHARED_SECRET`** is the only thing protecting your data over the network. Use a long random value and never commit it.
- **Access tokens** are encrypted with AES-256-GCM before storage. The encryption key lives only in your environment.
- **mTLS** (for `development`/`production` environments) means your Teller certificate must be present at startup. Never commit `.pem` or `.key` files — they are gitignored.
- **Webhooks** are verified via HMAC-SHA256 with a 3-minute replay window.

---

## Contributing

Contributions welcome! Here's what would make the biggest impact:

### Good first issues

- [ ] **Dark/light theme toggle** — CSS custom properties are already structured for it; just needs a toggle button and a `[data-theme="light"]` override block in `theme.css`
- [ ] **CSV export** — add a `GET /transactions/export?month=YYYY-MM` endpoint that streams a CSV; no new deps needed
- [ ] **Keyboard navigation** — tab/arrow key support for the month switcher and transaction feed
- [ ] **Loading skeletons** — replace the blank states while data loads with animated placeholder cards

### Bigger features

- [ ] **Mobile app** — React Native client hitting the same REST API; the backend is already a clean JSON API
- [ ] **Recurring transaction detection** — cluster by counterparty name + amount to auto-flag subscriptions; no ML needed, just grouping
- [ ] **Net worth tracking** — extend the Debt tab with asset accounts (Teller supports brokerage); show a net worth number alongside total debt
- [ ] **Budget categories** — let users assign custom categories to transactions and set per-category monthly budgets
- [ ] **AI spending digest** — weekly summary email generated by a local LLM (Ollama) or privacy-first API; raw transactions never leave the machine
- [ ] **Multi-user support** — separate SQLite databases per user, basic session auth; useful for couples sharing a server

### Before you open a PR

1. Run `npm test` — all tests must pass
2. Keep the zero-dependency philosophy for the backend (no new `npm` packages without discussion)
3. New backend features should include a test in `test/`
4. Follow the existing code style — no comments that describe *what* the code does, only *why*

---

## License

MIT
