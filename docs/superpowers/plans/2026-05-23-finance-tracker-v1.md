# Personal Finance Tracker v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Node/Express backend that links a bank via Teller (sandbox first, then real banks), syncs posted transactions into SQLite, and serves them to a local browser Connect+list page.

**Architecture:** Single Express server. A thin Teller API client handles mTLS (only in development/production; sandbox needs no cert) + HTTP Basic auth (access token as username). A reconciliation module syncs posted transactions with a 10-day lookback and ID-based upsert. SQLite via `better-sqlite3` (synchronous, single-file, zero external deps). Tokens encrypted at rest with AES-256-GCM. A static `connect.html` hosts Teller Connect and renders the transaction list.

**Tech Stack:** Node.js (≥20), Express 4, better-sqlite3, native `node:crypto` (AES-256-GCM + HMAC), native `https` Agent for mTLS, `node:test` + `node:assert` for tests (no test framework dep), Teller Connect JS (CDN) in the browser page.

---

## File Structure

| File | Responsibility |
|------|----------------|
| `package.json` | Deps, scripts (`start`, `dev`, `test`). |
| `.env.example` | Documents every env var. Real `.env` is gitignored. |
| `src/config.js` | Loads + validates env vars. Fails loud at startup if required ones missing/invalid. |
| `src/crypto.js` | AES-256-GCM `encrypt`/`decrypt` for tokens; `verifyWebhookSignature`. |
| `src/db.js` | SQLite connection, schema (DDL), all queries. |
| `src/teller.js` | Teller API client: mTLS agent, `listAccounts`, `listTransactions`. |
| `src/sync.js` | Reconciliation: fetch window, posted-only filter, upsert by id, fallback dedupe. |
| `src/server.js` | Express app + routes. Exported for testing; started by `src/index.js`. |
| `src/index.js` | Entry point: load config, open db, start server. |
| `public/connect.html` | Teller Connect page + transaction list (the v1 "app"). |
| `test/crypto.test.js` | Encrypt round-trip, tamper detection, signature verification. |
| `test/sync.test.js` | Reconciliation against fixture JSON. |
| `test/fixtures/transactions.js` | Hand-written Teller transaction fixtures. |

---

## Task 1: Project skeleton

**Files:**
- Create: `package.json`
- Create: `.env.example`
- Create: `.gitignore` (already exists from spec commit — verify, extend if needed)

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "finance-tracker",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": {
    "start": "node src/index.js",
    "dev": "node --watch src/index.js",
    "test": "node --test"
  },
  "dependencies": {
    "better-sqlite3": "^11.0.0",
    "express": "^4.19.0"
  }
}
```

- [ ] **Step 2: Create `.env.example`**

```bash
# sandbox | development | production
TELLER_ENV=sandbox
TELLER_APP_ID=app_xxx

# mTLS client cert + key (PEM). REQUIRED only when TELLER_ENV != sandbox.
# Provide as file paths (local) — values are loaded at startup.
TELLER_CERT_PATH=./certs/certificate.pem
TELLER_KEY_PATH=./certs/private_key.pem

# 64 hex chars = 32 bytes. Generate: openssl rand -hex 32
TOKEN_ENC_KEY=

# Static bearer secret the browser/app sends on every non-webhook request.
# Generate: openssl rand -hex 32
API_SHARED_SECRET=

# Teller webhook signing secret (from teller.io application settings).
# Optional in sandbox; REQUIRED once you enable webhooks.
TELLER_WEBHOOK_SECRET=

# SQLite file path.
DATABASE_PATH=./data/finance.db

PORT=4000
```

- [ ] **Step 3: Verify `.gitignore` covers secrets**

The repo already has `.gitignore` from the spec commit. Confirm it contains: `node_modules/`, `.env`, `*.pem`, `*.key`, `certs/`, `*.sqlite`, `*.db`, `.DS_Store`, and add `data/`. Edit the existing file to add `data/` if absent.

- [ ] **Step 4: Install deps**

Run: `npm install`
Expected: `node_modules/` created, `package-lock.json` written, no errors. `better-sqlite3` compiles a native binding — expect a short build step.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json .env.example .gitignore
git commit -m "chore: project skeleton with deps and env template"
```

---

## Task 2: Config loader

**Files:**
- Create: `src/config.js`

- [ ] **Step 1: Write `src/config.js`**

No dotenv dependency — Node ≥20.6 loads `.env` via `node --env-file`. To keep it simple and explicit, read from `process.env` and load `.env` manually only if present.

```js
import { readFileSync, existsSync } from "node:fs";

// Minimal .env loader (no dependency). Lines like KEY=value; ignores # comments.
function loadDotEnv(path = ".env") {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv();

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const TELLER_ENV = process.env.TELLER_ENV || "sandbox";
if (!["sandbox", "development", "production"].includes(TELLER_ENV)) {
  throw new Error(`Invalid TELLER_ENV: ${TELLER_ENV}`);
}

const encKeyHex = required("TOKEN_ENC_KEY");
if (!/^[0-9a-fA-F]{64}$/.test(encKeyHex)) {
  throw new Error("TOKEN_ENC_KEY must be 64 hex chars (32 bytes)");
}

// mTLS cert only required outside sandbox.
const needsCert = TELLER_ENV !== "sandbox";

export const config = {
  tellerEnv: TELLER_ENV,
  tellerAppId: process.env.TELLER_APP_ID || "",
  tellerCertPath: process.env.TELLER_CERT_PATH || "",
  tellerKeyPath: process.env.TELLER_KEY_PATH || "",
  needsCert,
  tokenEncKey: Buffer.from(encKeyHex, "hex"),
  apiSharedSecret: required("API_SHARED_SECRET"),
  webhookSecret: process.env.TELLER_WEBHOOK_SECRET || "",
  databasePath: process.env.DATABASE_PATH || "./data/finance.db",
  port: Number(process.env.PORT || 4000),
  tellerApiBase: "https://api.teller.io",
};

if (needsCert) {
  if (!existsSync(config.tellerCertPath) || !existsSync(config.tellerKeyPath)) {
    throw new Error(
      `TELLER_ENV=${TELLER_ENV} requires TELLER_CERT_PATH and TELLER_KEY_PATH to point to existing files`
    );
  }
}
```

- [ ] **Step 2: Smoke-test the loader**

Run: `TOKEN_ENC_KEY=$(openssl rand -hex 32) API_SHARED_SECRET=test node -e "import('./src/config.js').then(m=>console.log('ok', m.config.tellerEnv))"`
Expected: prints `ok sandbox`.

- [ ] **Step 3: Commit**

```bash
git add src/config.js
git commit -m "feat: env config loader with startup validation"
```

---

## Task 3: Crypto helper (TDD)

**Files:**
- Create: `src/crypto.js`
- Test: `test/crypto.test.js`

- [ ] **Step 1: Write the failing tests**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCipher, encrypt, decrypt, verifyWebhookSignature } from "../src/crypto.js";
import crypto from "node:crypto";

const key = crypto.randomBytes(32);

test("encrypt then decrypt round-trips", () => {
  const c = createCipher(key);
  const blob = c.encrypt("token_abc123");
  assert.equal(c.decrypt(blob), "token_abc123");
});

test("decrypt fails on tampered ciphertext", () => {
  const c = createCipher(key);
  const blob = c.encrypt("token_abc123");
  blob[blob.length - 1] ^= 0xff; // flip a byte
  assert.throws(() => c.decrypt(blob));
});

test("verifyWebhookSignature accepts a correct signature", () => {
  const secret = "whsec_test";
  const body = '{"id":"wh_1","type":"webhook.test"}';
  const ts = Math.floor(Date.now() / 1000).toString();
  const sig = crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  const header = `t=${ts},v1=${sig}`;
  assert.equal(verifyWebhookSignature(body, header, secret), true);
});

test("verifyWebhookSignature rejects a wrong signature", () => {
  const ts = Math.floor(Date.now() / 1000).toString();
  const header = `t=${ts},v1=deadbeef`;
  assert.equal(verifyWebhookSignature("{}", header, "whsec_test"), false);
});

test("verifyWebhookSignature rejects a stale timestamp (>3 min)", () => {
  const secret = "whsec_test";
  const body = "{}";
  const ts = (Math.floor(Date.now() / 1000) - 60 * 5).toString(); // 5 min old
  const sig = crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  const header = `t=${ts},v1=${sig}`;
  assert.equal(verifyWebhookSignature(body, header, secret), false);
});
```

- [ ] **Step 2: Run tests, verify they fail**

Run: `node --test test/crypto.test.js`
Expected: FAIL — cannot find module exports `createCipher`/`encrypt`/etc.

- [ ] **Step 3: Implement `src/crypto.js`**

Storage blob layout: `iv(12) || authTag(16) || ciphertext`.

```js
import crypto from "node:crypto";

const IV_LEN = 12;
const TAG_LEN = 16;

export function createCipher(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("AES-256-GCM key must be 32 bytes");
  }
  return {
    encrypt(plaintext) {
      const iv = crypto.randomBytes(IV_LEN);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, ct]);
    },
    decrypt(blob) {
      const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
      const iv = buf.subarray(0, IV_LEN);
      const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
      const ct = buf.subarray(IV_LEN + TAG_LEN);
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
    },
  };
}

// Convenience module-level wrappers used by db.js (key injected there).
export function encrypt(key, plaintext) {
  return createCipher(key).encrypt(plaintext);
}
export function decrypt(key, blob) {
  return createCipher(key).decrypt(blob);
}

// Teller-Signature: t=<unixts>,v1=<hex>[,v1=<hex>...]
// signed_message = `${ts}.${rawBody}`; HMAC-SHA256 keyed by signing secret.
// Reject if ts older than 3 minutes.
export function verifyWebhookSignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const parts = Object.create(null);
  const sigs = [];
  for (const piece of header.split(",")) {
    const [k, v] = piece.split("=");
    if (k === "t") parts.t = v;
    else if (k === "v1") sigs.push(v);
  }
  if (!parts.t || sigs.length === 0) return false;

  const ts = Number(parts.t);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > 180) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${parts.t}.${rawBody}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");

  return sigs.some((s) => {
    const sBuf = Buffer.from(s, "hex");
    return sBuf.length === expectedBuf.length && crypto.timingSafeEqual(sBuf, expectedBuf);
  });
}
```

Note: the `test/crypto.test.js` above imports `createCipher`, `encrypt`, `decrypt`, `verifyWebhookSignature`. The round-trip/tamper tests use `createCipher`. All four exports exist.

- [ ] **Step 4: Run tests, verify they pass**

Run: `node --test test/crypto.test.js`
Expected: PASS — 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/crypto.js test/crypto.test.js
git commit -m "feat: AES-256-GCM token crypto and Teller webhook signature verification"
```

---

## Task 4: Database layer

**Files:**
- Create: `src/db.js`

- [ ] **Step 1: Write `src/db.js`**

Opens the DB (creating parent dir + file), applies schema idempotently, exposes query functions. Token encryption is done here using the config key so callers never touch plaintext storage.

```js
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config.js";
import { createCipher } from "./crypto.js";

const cipher = createCipher(config.tokenEncKey);

let db;

export function openDb(path = config.databasePath) {
  mkdirSync(dirname(path), { recursive: true });
  db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate();
  return db;
}

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teller_enrollment_id TEXT UNIQUE NOT NULL,
      access_token_encrypted BLOB NOT NULL,
      institution_name TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      last_synced_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      enrollment_id INTEGER NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
      teller_account_id TEXT UNIQUE NOT NULL,
      name TEXT,
      type TEXT,
      subtype TEXT,
      last_four TEXT
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      teller_tx_id TEXT UNIQUE NOT NULL,
      date TEXT NOT NULL,
      amount TEXT NOT NULL,
      status TEXT NOT NULL,
      type TEXT,
      counterparty_name TEXT,
      teller_category TEXT,
      description TEXT,
      raw_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date);
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
  `);
}

// --- Enrollments ---
export function upsertEnrollment({ tellerEnrollmentId, accessToken, institutionName }) {
  const enc = cipher.encrypt(accessToken);
  const row = db
    .prepare(
      `INSERT INTO enrollments (teller_enrollment_id, access_token_encrypted, institution_name)
       VALUES (?, ?, ?)
       ON CONFLICT(teller_enrollment_id) DO UPDATE SET
         access_token_encrypted = excluded.access_token_encrypted,
         institution_name = excluded.institution_name,
         status = 'active'
       RETURNING id`
    )
    .get(tellerEnrollmentId, enc, institutionName ?? null);
  return row.id;
}

export function getEnrollmentByTellerId(tellerEnrollmentId) {
  return db
    .prepare(`SELECT * FROM enrollments WHERE teller_enrollment_id = ?`)
    .get(tellerEnrollmentId);
}

export function getEnrollmentAccessToken(enrollmentRow) {
  return cipher.decrypt(enrollmentRow.access_token_encrypted);
}

export function listEnrollments() {
  return db.prepare(`SELECT * FROM enrollments`).all();
}

export function setEnrollmentStatus(tellerEnrollmentId, status) {
  db.prepare(`UPDATE enrollments SET status = ? WHERE teller_enrollment_id = ?`).run(
    status,
    tellerEnrollmentId
  );
}

export function setEnrollmentSynced(enrollmentId, isoTime) {
  db.prepare(`UPDATE enrollments SET last_synced_at = ? WHERE id = ?`).run(isoTime, enrollmentId);
}

export function setEnrollmentInstitution(enrollmentId, name) {
  db.prepare(`UPDATE enrollments SET institution_name = ? WHERE id = ?`).run(name, enrollmentId);
}

// --- Accounts ---
export function upsertAccount({ enrollmentId, tellerAccountId, name, type, subtype, lastFour }) {
  const row = db
    .prepare(
      `INSERT INTO accounts (enrollment_id, teller_account_id, name, type, subtype, last_four)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(teller_account_id) DO UPDATE SET
         name = excluded.name, type = excluded.type,
         subtype = excluded.subtype, last_four = excluded.last_four
       RETURNING id`
    )
    .get(enrollmentId, tellerAccountId, name ?? null, type ?? null, subtype ?? null, lastFour ?? null);
  return row.id;
}

export function getAccountByTellerId(tellerAccountId) {
  return db.prepare(`SELECT * FROM accounts WHERE teller_account_id = ?`).get(tellerAccountId);
}

export function listAccountsForEnrollment(enrollmentId) {
  return db.prepare(`SELECT * FROM accounts WHERE enrollment_id = ?`).all(enrollmentId);
}

// --- Transactions ---
export function getTxByTellerId(tellerTxId) {
  return db.prepare(`SELECT * FROM transactions WHERE teller_tx_id = ?`).get(tellerTxId);
}

// Fallback dedupe: same account, same amount, date within ±3 days, same counterparty.
export function findTxFuzzy({ accountId, amount, date, counterpartyName }) {
  return db
    .prepare(
      `SELECT * FROM transactions
       WHERE account_id = ? AND amount = ?
         AND date BETWEEN date(?, '-3 days') AND date(?, '+3 days')
         AND IFNULL(counterparty_name,'') = IFNULL(?,'')
       LIMIT 1`
    )
    .get(accountId, amount, date, date, counterpartyName ?? null);
}

export function insertTx(t) {
  db.prepare(
    `INSERT INTO transactions
       (account_id, teller_tx_id, date, amount, status, type, counterparty_name,
        teller_category, description, raw_json)
     VALUES (@accountId, @tellerTxId, @date, @amount, @status, @type, @counterpartyName,
        @tellerCategory, @description, @rawJson)`
  ).run(t);
}

export function updateTxById(rowId, t) {
  db.prepare(
    `UPDATE transactions SET
       teller_tx_id = @tellerTxId, date = @date, amount = @amount, status = @status,
       type = @type, counterparty_name = @counterpartyName, teller_category = @tellerCategory,
       description = @description, raw_json = @rawJson, updated_at = datetime('now')
     WHERE id = @rowId`
  ).run({ ...t, rowId });
}

export function listTransactions({ month } = {}) {
  if (month) {
    // month = 'YYYY-MM'
    return db
      .prepare(
        `SELECT t.*, a.name AS account_name FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE substr(t.date,1,7) = ?
         ORDER BY t.date DESC, t.id DESC`
      )
      .all(month);
  }
  return db
    .prepare(
      `SELECT t.*, a.name AS account_name FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       ORDER BY t.date DESC, t.id DESC LIMIT 500`
    )
    .all();
}

// Run a function inside a transaction (for atomic sync commits).
export function inTransaction(fn) {
  return db.transaction(fn)();
}

export function getDb() {
  return db;
}
```

- [ ] **Step 2: Smoke-test the schema**

Run: `TOKEN_ENC_KEY=$(openssl rand -hex 32) API_SHARED_SECRET=test DATABASE_PATH=./data/smoke.db node -e "import('./src/db.js').then(m=>{m.openDb();const id=m.upsertEnrollment({tellerEnrollmentId:'enr_x',accessToken:'tok_y',institutionName:'Bank'});const e=m.getEnrollmentByTellerId('enr_x');console.log('token-roundtrip:', m.getEnrollmentAccessToken(e)==='tok_y');})"`
Expected: prints `token-roundtrip: true`.

- [ ] **Step 3: Clean up smoke db**

Run: `rm -f ./data/smoke.db ./data/smoke.db-wal ./data/smoke.db-shm`
Expected: no error.

- [ ] **Step 4: Commit**

```bash
git add src/db.js
git commit -m "feat: SQLite schema and queries with encrypted token storage"
```

---

## Task 5: Teller API client

**Files:**
- Create: `src/teller.js`

- [ ] **Step 1: Write `src/teller.js`**

Uses native `fetch` with a custom `https.Agent` carrying the client cert (only outside sandbox). Access token is the Basic auth username, empty password.

```js
import https from "node:https";
import { readFileSync } from "node:fs";
import { config } from "./config.js";

let agent; // lazy mTLS agent, reused across requests
function getAgent() {
  if (config.tellerEnv === "sandbox") return undefined; // no client cert in sandbox
  if (!agent) {
    agent = new https.Agent({
      cert: readFileSync(config.tellerCertPath),
      key: readFileSync(config.tellerKeyPath),
      keepAlive: true,
    });
  }
  return agent;
}

function authHeader(accessToken) {
  // HTTP Basic: username = access token, empty password.
  const b64 = Buffer.from(`${accessToken}:`).toString("base64");
  return `Basic ${b64}`;
}

async function tellerGet(path, accessToken) {
  const res = await fetch(`${config.tellerApiBase}${path}`, {
    method: "GET",
    headers: { Authorization: authHeader(accessToken), Accept: "application/json" },
    dispatcher: undefined,
    // Node's fetch honors `agent` via the undici option below in newer versions;
    // for mTLS we attach the agent through the `https` global by using node-fetch-style:
    agent: getAgent(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`Teller GET ${path} failed: ${res.status} ${text}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function listAccounts(accessToken) {
  return tellerGet(`/accounts`, accessToken);
}

// startDate/endDate are ISO 'YYYY-MM-DD' (optional). count/fromId for pagination.
export async function listTransactions(accessToken, accountId, { startDate, endDate, count, fromId } = {}) {
  const qs = new URLSearchParams();
  if (startDate) qs.set("start_date", startDate);
  if (endDate) qs.set("end_date", endDate);
  if (count) qs.set("count", String(count));
  if (fromId) qs.set("from_id", fromId);
  const suffix = qs.toString() ? `?${qs}` : "";
  return tellerGet(`/accounts/${accountId}/transactions${suffix}`, accessToken);
}
```

> **Implementer note on mTLS + fetch:** Node's global `fetch` (undici) does not accept a Node `https.Agent` via the `agent` option the way `node-fetch` did. If a runtime test shows the `agent` option is ignored, switch `tellerGet` to use `https.request` directly with `{ cert, key }` options, or construct an undici `Agent` with `connect: { cert, key }` and pass it as `dispatcher`. Validate this in Task 8 (sandbox needs no cert, so this only matters when you flip to `development`). For sandbox the plain `fetch` works as written.

- [ ] **Step 2: Syntax-check the module loads**

Run: `TOKEN_ENC_KEY=$(openssl rand -hex 32) API_SHARED_SECRET=test node -e "import('./src/teller.js').then(()=>console.log('teller module ok'))"`
Expected: prints `teller module ok`.

- [ ] **Step 3: Commit**

```bash
git add src/teller.js
git commit -m "feat: Teller API client with conditional mTLS and basic auth"
```

---

## Task 6: Sync / reconciliation (TDD)

**Files:**
- Create: `src/sync.js`
- Test: `test/sync.test.js`
- Test fixtures: `test/fixtures/transactions.js`

This is the core logic. To keep it testable without a live DB or network, `reconcile` is a pure function over an injected data-access object and a list of raw Teller transactions. `syncEnrollment` (the network+DB orchestration) wires the real `db` and `teller` modules to it.

- [ ] **Step 1: Write fixtures**

```js
// test/fixtures/transactions.js
// Minimal Teller-shaped transactions for reconciliation tests.
export function tx({ id, date, amount, status = "posted", category = "general", counterparty = "STARBUCKS", type = "card_payment" }) {
  return {
    id,
    account_id: "acc_1",
    date,
    amount,
    status,
    type,
    description: `${counterparty} purchase`,
    details: { processing_status: "complete", category, counterparty: { name: counterparty, type: "organization" } },
  };
}
```

- [ ] **Step 2: Write the failing tests**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "../src/sync.js";
import { tx } from "./fixtures/transactions.js";

// Fake DB: in-memory store keyed by teller_tx_id, plus fuzzy lookup.
function fakeDb(initial = []) {
  const rows = initial.map((r, i) => ({ id: i + 1, ...r }));
  let nextId = rows.length + 1;
  return {
    rows,
    getTxByTellerId: (tid) => rows.find((r) => r.teller_tx_id === tid),
    findTxFuzzy: ({ accountId, amount, date, counterpartyName }) =>
      rows.find(
        (r) =>
          r.account_id === accountId &&
          r.amount === amount &&
          Math.abs(Date.parse(r.date) - Date.parse(date)) <= 3 * 86400000 &&
          (r.counterparty_name || "") === (counterpartyName || "")
      ),
    insertTx: (t) => { rows.push({ id: nextId++, ...t }); },
    updateTxById: (rowId, t) => {
      const idx = rows.findIndex((r) => r.id === rowId);
      rows[idx] = { ...rows[idx], ...t };
    },
  };
}

const ACCOUNT_ID = 7; // local DB account row id

test("posted transactions are inserted; pending are skipped", () => {
  const db = fakeDb();
  const raw = [
    tx({ id: "txn_a", date: "2026-05-10", amount: "12.50", status: "posted" }),
    tx({ id: "txn_b", date: "2026-05-11", amount: "4.00", status: "pending" }),
  ];
  const stats = reconcile(db, ACCOUNT_ID, raw);
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].teller_tx_id, "txn_a");
  assert.equal(stats.inserted, 1);
  assert.equal(stats.skippedPending, 1);
});

test("re-syncing the same posted tx updates, does not duplicate", () => {
  const db = fakeDb();
  reconcile(db, ACCOUNT_ID, [tx({ id: "txn_a", date: "2026-05-10", amount: "12.50" })]);
  // Same id, amount changed slightly (e.g. tip finalized)
  const stats = reconcile(db, ACCOUNT_ID, [tx({ id: "txn_a", date: "2026-05-10", amount: "13.75" })]);
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].amount, "13.75");
  assert.equal(stats.updated, 1);
  assert.equal(stats.inserted, 0);
});

test("re-IDed posting matches an existing fuzzy row instead of duplicating", () => {
  // Existing stored row originally from a pending->posted with a now-stale id.
  const db = fakeDb([
    {
      teller_tx_id: "txn_old",
      account_id: ACCOUNT_ID,
      amount: "20.00",
      date: "2026-05-09",
      counterparty_name: "STARBUCKS",
      status: "posted",
    },
  ]);
  // New posting, new id, same amount, date within 3 days, same counterparty.
  const stats = reconcile(db, ACCOUNT_ID, [
    tx({ id: "txn_new", date: "2026-05-11", amount: "20.00", counterparty: "STARBUCKS" }),
  ]);
  assert.equal(db.rows.length, 1, "should not duplicate");
  assert.equal(db.rows[0].teller_tx_id, "txn_new", "row updated to new id");
  assert.equal(stats.updated, 1);
  assert.equal(stats.inserted, 0);
});

test("idempotent replay produces no changes the second time", () => {
  const db = fakeDb();
  const raw = [tx({ id: "txn_a", date: "2026-05-10", amount: "12.50" })];
  reconcile(db, ACCOUNT_ID, raw);
  const stats = reconcile(db, ACCOUNT_ID, raw);
  assert.equal(db.rows.length, 1);
  assert.equal(stats.inserted, 0);
  assert.equal(stats.updated, 1); // matched by id, re-written identically
});
```

- [ ] **Step 3: Run tests, verify they fail**

Run: `node --test test/sync.test.js`
Expected: FAIL — `reconcile` not exported.

- [ ] **Step 4: Implement `src/sync.js`**

```js
import { config } from "./config.js";
import * as db from "./db.js";
import { listAccounts, listTransactions } from "./teller.js";

// Map a raw Teller transaction to our DB row shape.
function mapTx(accountId, raw) {
  return {
    accountId,
    tellerTxId: raw.id,
    date: raw.date,
    amount: raw.amount,
    status: raw.status,
    type: raw.type ?? null,
    counterpartyName: raw.details?.counterparty?.name ?? null,
    tellerCategory: raw.details?.category ?? null,
    description: raw.description ?? null,
    rawJson: JSON.stringify(raw),
  };
}

// Pure reconciliation over an injected data-access object `dao`.
// dao: { getTxByTellerId, findTxFuzzy, insertTx, updateTxById }
// accountId: local DB account row id. rawList: array of raw Teller tx.
export function reconcile(dao, accountId, rawList) {
  const stats = { inserted: 0, updated: 0, skippedPending: 0 };
  for (const raw of rawList) {
    if (raw.status !== "posted") {
      stats.skippedPending++;
      continue;
    }
    const mapped = mapTx(accountId, raw);

    const byId = dao.getTxByTellerId(mapped.tellerTxId);
    if (byId) {
      dao.updateTxById(byId.id, mapped);
      stats.updated++;
      continue;
    }
    const fuzzy = dao.findTxFuzzy({
      accountId,
      amount: mapped.amount,
      date: mapped.date,
      counterpartyName: mapped.counterpartyName,
    });
    if (fuzzy) {
      dao.updateTxById(fuzzy.id, mapped);
      stats.updated++;
      continue;
    }
    dao.insertTx(mapped);
    stats.inserted++;
  }
  return stats;
}

// 10-day lookback from last sync; 24 months on first sync.
function computeStartDate(lastSyncedAt) {
  const d = new Date();
  if (lastSyncedAt) {
    const last = new Date(lastSyncedAt);
    last.setDate(last.getDate() - 10);
    return last.toISOString().slice(0, 10);
  }
  d.setMonth(d.getMonth() - 24);
  return d.toISOString().slice(0, 10);
}

// Orchestrates network + DB for one enrollment. Atomic per enrollment:
// last_synced_at only advances if everything succeeded.
export async function syncEnrollment(enrollmentRow) {
  const accessToken = db.getEnrollmentAccessToken(enrollmentRow);

  // Refresh accounts.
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

  // Derive institution name from the accounts API (it's account.institution.name,
  // per examples-master/static/index.js:91). Only set it once if not already known.
  if (!enrollmentRow.institution_name && apiAccounts[0]?.institution?.name) {
    db.setEnrollmentInstitution(enrollmentRow.id, apiAccounts[0].institution.name);
  }

  const startDate = computeStartDate(enrollmentRow.last_synced_at);
  const totals = { inserted: 0, updated: 0, skippedPending: 0 };

  for (const a of apiAccounts) {
    const localAccount = db.getAccountByTellerId(a.id);
    // Paginate the window if it exceeds `count`.
    let fromId;
    const seen = new Set();
    /* eslint-disable no-constant-condition */
    while (true) {
      const batch = await listTransactions(accessToken, a.id, {
        startDate,
        count: 250,
        fromId,
      });
      if (!Array.isArray(batch) || batch.length === 0) break;
      const stats = db.inTransaction(() => reconcile(db, localAccount.id, batch));
      totals.inserted += stats.inserted;
      totals.updated += stats.updated;
      totals.skippedPending += stats.skippedPending;

      const last = batch[batch.length - 1];
      if (batch.length < 250 || seen.has(last.id)) break;
      seen.add(last.id);
      fromId = last.id; // paginate backward to older transactions
    }
  }

  db.setEnrollmentSynced(enrollmentRow.id, new Date().toISOString());
  return totals;
}
```

> Note: `reconcile` takes `db` (the module) as `dao` in `syncEnrollment` — the module exports `getTxByTellerId`, `findTxFuzzy`, `insertTx`, `updateTxById`, matching the `dao` interface the tests fake.

- [ ] **Step 5: Run tests, verify they pass**

Run: `node --test test/sync.test.js`
Expected: PASS — 4 tests pass.

- [ ] **Step 6: Run the full suite**

Run: `npm test`
Expected: all crypto + sync tests pass.

- [ ] **Step 7: Commit**

```bash
git add src/sync.js test/sync.test.js test/fixtures/transactions.js
git commit -m "feat: transaction reconciliation with posted-only filter and fuzzy dedupe"
```

---

## Task 7: Express server + routes

**Files:**
- Create: `src/server.js`
- Create: `src/index.js`

- [ ] **Step 1: Write `src/server.js`**

```js
import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { config } from "./config.js";
import * as db from "./db.js";
import { verifyWebhookSignature } from "./crypto.js";
import { syncEnrollment } from "./sync.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Shared-secret guard for all non-webhook API routes.
function requireSecret(req, res, next) {
  const auth = req.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || token !== config.apiSharedSecret) {
    return res.status(401).json({ error: "unauthorized" });
  }
  next();
}

export function createServer() {
  const app = express();

  // Webhook needs the raw body for signature verification — register BEFORE json parser.
  app.post(
    "/webhooks/teller",
    express.raw({ type: "*/*" }),
    async (req, res) => {
      const raw = req.body.toString("utf8");
      const sig = req.get("teller-signature");
      if (!verifyWebhookSignature(raw, sig, config.webhookSecret)) {
        return res.status(401).json({ error: "bad signature" });
      }
      let event;
      try {
        event = JSON.parse(raw);
      } catch {
        return res.status(400).json({ error: "invalid json" });
      }

      // Ack fast; process known events.
      res.status(200).json({ ok: true });

      try {
        if (event.type === "enrollment.disconnected") {
          const enrId = event.payload?.enrollment_id;
          if (enrId) db.setEnrollmentStatus(enrId, "disconnected");
        } else if (event.type === "transactions.processed") {
          const enrId = event.payload?.enrollment_id;
          const enr = enrId ? db.getEnrollmentByTellerId(enrId) : null;
          if (enr) await syncEnrollment(enr);
        }
      } catch (err) {
        console.error("webhook processing error:", err);
      }
    }
  );

  app.use(express.json());

  // Store a new enrollment from the Connect page, then do the first sync.
  app.post("/enrollments", requireSecret, async (req, res) => {
    const { accessToken, enrollmentId } = req.body || {};
    if (!accessToken || !enrollmentId) {
      return res.status(400).json({ error: "accessToken and enrollmentId required" });
    }
    // institutionName is null at first; syncEnrollment fills it from the accounts API.
    db.upsertEnrollment({ tellerEnrollmentId: enrollmentId, accessToken, institutionName: null });
    const enr = db.getEnrollmentByTellerId(enrollmentId);
    try {
      const totals = await syncEnrollment(enr);
      res.json({ ok: true, totals });
    } catch (err) {
      console.error("initial sync failed:", err);
      res.status(502).json({ ok: false, error: "sync failed", detail: String(err.message || err) });
    }
  });

  app.get("/transactions", requireSecret, (req, res) => {
    const month = req.query.month; // 'YYYY-MM' optional
    if (month && !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: "month must be YYYY-MM" });
    }
    res.json(db.listTransactions({ month }));
  });

  app.post("/sync/:enrollmentId", requireSecret, async (req, res) => {
    const enr = db.getEnrollmentByTellerId(req.params.enrollmentId);
    if (!enr) return res.status(404).json({ error: "enrollment not found" });
    try {
      const totals = await syncEnrollment(enr);
      res.json({ ok: true, totals });
    } catch (err) {
      res.status(502).json({ ok: false, error: String(err.message || err) });
    }
  });

  // Expose minimal client config to the Connect page (NOT the shared secret).
  app.get("/config.json", (_req, res) => {
    res.json({ tellerAppId: config.tellerAppId, tellerEnv: config.tellerEnv });
  });

  app.use(express.static(join(__dirname, "..", "public")));

  return app;
}
```

> Security note on `/config.json`: it deliberately exposes only `tellerAppId` and `tellerEnv` (both non-secret — the app id is public client config). The `API_SHARED_SECRET` is never sent here; the Connect page is told the secret separately (see Task 9 note).

- [ ] **Step 2: Write `src/index.js`**

```js
import { config } from "./config.js";
import { openDb } from "./db.js";
import { createServer } from "./server.js";

openDb();
const app = createServer();
app.listen(config.port, () => {
  console.log(`finance-tracker listening on http://localhost:${config.port} (env=${config.tellerEnv})`);
});
```

- [ ] **Step 3: Boot the server and hit it**

Run:
```bash
TOKEN_ENC_KEY=$(openssl rand -hex 32) API_SHARED_SECRET=secret123 DATABASE_PATH=./data/boot.db PORT=4000 node src/index.js &
sleep 1
echo "--- unauth (expect 401) ---"; curl -s -o /dev/null -w "%{http_code}\n" http://localhost:4000/transactions
echo "--- auth (expect 200 + []) ---"; curl -s -H "Authorization: Bearer secret123" http://localhost:4000/transactions
echo "--- config ---"; curl -s http://localhost:4000/config.json
kill %1
```
Expected: first code `401`; second prints `[]`; config prints `{"tellerAppId":"","tellerEnv":"sandbox"}`.

- [ ] **Step 4: Clean up boot db**

Run: `rm -f ./data/boot.db ./data/boot.db-wal ./data/boot.db-shm`
Expected: no error.

- [ ] **Step 5: Commit**

```bash
git add src/server.js src/index.js
git commit -m "feat: express server with enrollments, transactions, sync, and signed webhook"
```

---

## Task 8: Connect page (the v1 "app")

**Files:**
- Create: `public/connect.html`

- [ ] **Step 1: Write `public/connect.html`**

The page loads Teller Connect, links a bank, posts the result to `/enrollments`, then renders transactions. The shared secret is entered once by you and kept in `sessionStorage` (this is a local single-user tool; the secret never ships in the file).

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Finance Tracker</title>
  <script src="https://cdn.teller.io/connect/connect.js"></script>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; max-width: 720px; margin: 2rem auto; padding: 0 1rem; }
    button { padding: .6rem 1rem; font-size: 1rem; cursor: pointer; }
    .tx { display: flex; justify-content: space-between; padding: .5rem 0; border-bottom: 1px solid #eee; }
    .meta { color: #666; font-size: .85rem; }
    .amt { font-variant-numeric: tabular-nums; }
    #secretRow input { padding: .5rem; width: 22rem; }
    h1 { font-size: 1.4rem; }
  </style>
</head>
<body>
  <h1>Finance Tracker</h1>

  <div id="secretRow">
    <label>API secret: <input id="secret" type="password" placeholder="API_SHARED_SECRET" /></label>
    <button id="saveSecret">Save</button>
  </div>

  <p>
    <button id="link">Link a bank</button>
    <button id="refresh">Refresh transactions</button>
  </p>

  <div id="status" class="meta"></div>
  <div id="list"></div>

  <script>
    const $ = (id) => document.getElementById(id);
    const getSecret = () => sessionStorage.getItem("apiSecret") || "";

    $("secret").value = getSecret();
    $("saveSecret").onclick = () => {
      sessionStorage.setItem("apiSecret", $("secret").value.trim());
      setStatus("Secret saved for this session.");
    };

    function setStatus(msg) { $("status").textContent = msg; }

    async function api(path, opts = {}) {
      const res = await fetch(path, {
        ...opts,
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + getSecret(), ...(opts.headers || {}) },
      });
      if (!res.ok) throw new Error((await res.text()) || res.status);
      return res.json();
    }

    async function loadTransactions() {
      try {
        const txns = await api("/transactions");
        $("list").innerHTML = txns.length ? "" : "<p class='meta'>No transactions yet.</p>";
        for (const t of txns) {
          const row = document.createElement("div");
          row.className = "tx";
          row.innerHTML =
            `<div><div>${t.counterparty_name || t.description || "—"}</div>` +
            `<div class="meta">${t.date} · ${t.account_name || ""} · ${t.teller_category || ""}</div></div>` +
            `<div class="amt">${t.amount}</div>`;
          $("list").appendChild(row);
        }
      } catch (e) { setStatus("Load failed: " + e.message); }
    }

    $("refresh").onclick = loadTransactions;

    $("link").onclick = async () => {
      if (!getSecret()) return setStatus("Enter and save your API secret first.");
      const cfg = await fetch("/config.json").then((r) => r.json());
      const teller = TellerConnect.setup({
        applicationId: cfg.tellerAppId,
        environment: cfg.tellerEnv,            // 'sandbox' first
        products: ["transactions", "balance"],
        onSuccess: async (e) => {
          // Verified against Teller's official static example (static/index.js:390-396):
          // e.accessToken, e.enrollment.id, e.user.id. Institution NAME is not reliably
          // on the enrollment object — the backend derives it from the accounts API
          // (account.institution.name) during the first sync, so we don't send it here.
          setStatus("Linked. Syncing…");
          try {
            const r = await api("/enrollments", {
              method: "POST",
              body: JSON.stringify({
                accessToken: e.accessToken,
                enrollmentId: e.enrollment.id,
              }),
            });
            setStatus(`Synced: +${r.totals.inserted} new, ${r.totals.updated} updated.`);
            loadTransactions();
          } catch (e) { setStatus("Enroll/sync failed: " + e.message); }
        },
        onExit: () => setStatus("Link cancelled."),
      });
      teller.open();
    };

    loadTransactions();
  </script>
</body>
</html>
```

> **Implementer note:** The `onSuccess` payload shape (`e.accessToken`, `e.enrollment.id`, `e.user.id`) is verified against Teller's official static example at `examples-master/static/index.js:390-396` and `:146`/`:309`. The CDN script `https://cdn.teller.io/connect/connect.js` and `TellerConnect.setup({ applicationId, environment, products, onSuccess, onExit })` are also confirmed there.
>
> **Design divergence (intentional):** Teller's official example proxies `/api/*` → `api.teller.io` and lets the *browser* hold the access token, calling Teller directly. Our design is deliberately more secure: the backend holds the token (encrypted) and the browser never sees it after enrollment. This matches the spec requirement that tokens never live on a client. The tradeoff is that all Teller calls go through our endpoints (`/enrollments`, `/sync`), not a transparent proxy — which is exactly what we want.

- [ ] **Step 2: Commit**

```bash
git add public/connect.html
git commit -m "feat: browser Teller Connect page with transaction list"
```

---

## Task 9: Sandbox end-to-end validation (manual)

**Files:** none (validation only)

- [ ] **Step 1: Create a real local `.env`**

```bash
cp .env.example .env
```
Then edit `.env`: set `TELLER_ENV=sandbox`, `TELLER_APP_ID=<your app id from teller.io>`, `TOKEN_ENC_KEY=$(openssl rand -hex 32)` (paste the value), `API_SHARED_SECRET=$(openssl rand -hex 32)` (paste the value). Leave cert paths and webhook secret blank for sandbox.

- [ ] **Step 2: Start the server**

Run: `npm run dev`
Expected: `finance-tracker listening on http://localhost:4000 (env=sandbox)`.

- [ ] **Step 3: Link the sandbox bank**

Open `http://localhost:4000` in a browser. Enter your `API_SHARED_SECRET`, click Save. Click "Link a bank", choose **Teller Bank**, use sandbox test credentials (`username` / `password` per Teller's sandbox docs). On success the status shows a sync count and transactions render.

Expected: a list of sandbox transactions appears, none with `status = pending` visible (posted-only). Verify the DB directly:

Run: `node -e "import('better-sqlite3').then(({default:D})=>{const db=new D('./data/finance.db');console.log('tx count:', db.prepare('SELECT count(*) c FROM transactions').get().c);console.log('any pending:', db.prepare(\"SELECT count(*) c FROM transactions WHERE status!='posted'\").get().c);})"`
Expected: tx count > 0; any pending = 0.

- [ ] **Step 4: Verify idempotent re-sync**

Click "Link a bank" again with the same sandbox bank (or call the sync endpoint). Confirm the transaction count does not double.

Run: `curl -s -X POST -H "Authorization: Bearer $(grep API_SHARED_SECRET .env | cut -d= -f2)" http://localhost:4000/sync/<enrollment_id>`
(Use the enrollment id printed during linking, or query it from the `enrollments` table.)
Expected: JSON with `inserted: 0` (or near 0) and `updated` > 0 — no duplicates.

- [ ] **Step 5: Document the result**

Append a short "Validated in sandbox on <date>" note to the spec's status, and stop here for v1 review. Flipping to real banks (setting `TELLER_ENV=development`, adding the mTLS cert, connecting Amex/Chase/PNC/Discover) and Fly.io deployment are the first follow-ups after this plan is reviewed.

- [ ] **Step 6: Commit the validation note**

```bash
git add docs/superpowers/specs/2026-05-23-finance-tracker-v1-design.md
git commit -m "docs: record sandbox validation result"
```

---

## Deferred to follow-up (not in this plan)
- Flip to `development`: add mTLS cert/key, set `TELLER_ENV=development`, verify the `agent`/`dispatcher` mTLS path in `src/teller.js` works with real banks.
- Fly.io deploy: `fly.toml`, persistent volume for SQLite at `DATABASE_PATH`, secrets (`TOKEN_ENC_KEY`, `API_SHARED_SECRET`, `TELLER_WEBHOOK_SECRET`, cert/key) via `fly secrets set`, register the public `/webhooks/teller` URL in Teller settings.
- v2 features: categories, budgets/limits, income view, alerts, SwiftUI/TellerKit iPhone app, reconnect UI.
```
