import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "../src/sync.js";
import { tx } from "./fixtures/transactions.js";

// Fake DB simulating real SQLite: stores snake_case rows, accepts camelCase write objects.
function fakeDb(initial = []) {
  const rows = initial.map((r, i) => ({ id: i + 1, ...r }));
  let nextId = rows.length + 1;
  // Translate a camelCase write object (from mapTx) into a snake_case stored row.
  const toRow = (t) => ({
    account_id: t.accountId,
    teller_tx_id: t.tellerTxId,
    date: t.date,
    amount: t.amount,
    status: t.status,
    type: t.type,
    counterparty_name: t.counterpartyName,
    teller_category: t.tellerCategory,
    description: t.description,
    raw_json: t.rawJson,
  });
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
    insertTx: (t) => { rows.push({ id: nextId++, ...toRow(t) }); },
    updateTxById: (rowId, t) => {
      const idx = rows.findIndex((r) => r.id === rowId);
      rows[idx] = { ...rows[idx], ...toRow(t) };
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

test("two same-amount null-counterparty txns within 3 days do NOT merge", () => {
  const db = fakeDb();
  // Two distinct payments, same amount, 2 days apart, no counterparty name.
  const a = tx({ id: "txn_p1", date: "2026-05-01", amount: "1200.00", counterparty: null });
  const b = tx({ id: "txn_p2", date: "2026-05-03", amount: "1200.00", counterparty: null });
  reconcile(db, ACCOUNT_ID, [a]);
  const stats = reconcile(db, ACCOUNT_ID, [b]);
  assert.equal(db.rows.length, 2, "distinct null-counterparty txns must not merge");
  assert.equal(stats.inserted, 1);
  assert.equal(stats.updated, 0);
});
