import { getSecret, clearSecret } from "./secret.js";

async function request(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + getSecret(),
      ...(opts.headers || {}),
    },
  });
  if (res.status === 401) {
    clearSecret();
    throw new Error("unauthorized");
  }
  if (!res.ok) throw new Error((await res.text()) || String(res.status));
  return res.json();
}

export const getSummary = (month) =>
  request(`/summary${month ? `?month=${month}` : ""}`);
export const getTransactions = (month) =>
  request(`/transactions${month ? `?month=${month}` : ""}`);
export const getUtilization = () => request(`/utilization`);
export const saveCardLimit = (accountId, limit) =>
  request(`/card-limits`, { method: "POST", body: JSON.stringify({ accountId, limit }) });
export const refreshBalances = () =>
  request(`/balances/refresh`, { method: "POST" });
export const getTarget = (month) => request(`/target?month=${month}`);
export const saveTarget = (month, amount) =>
  request(`/target`, { method: "POST", body: JSON.stringify({ month, amount }) });
