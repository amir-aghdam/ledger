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
    CREATE TABLE IF NOT EXISTS spending_targets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT UNIQUE NOT NULL,
      target_amount TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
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
