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
