export const money = (n) =>
  (Number(n) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
export const pct = (n) => (n == null ? "—" : `${Number(n).toFixed(1)}%`);
