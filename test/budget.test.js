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
