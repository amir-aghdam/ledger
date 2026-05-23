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
