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

// GET /accounts/:id/balances → { ledger, available, ... } (single object).
export async function listBalances(accessToken, accountId) {
  return tellerGet(`/accounts/${accountId}/balances`, accessToken);
}
