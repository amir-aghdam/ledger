export function budgetStatus(spending, target) {
  if (target == null) {
    return { hasTarget: false, spent: spending, target: null, remaining: null, pct: null, state: "none" };
  }
  const spent = Number(spending) || 0;
  const tgt = Number(target);
  const remaining = tgt - spent;
  const pct = (spent / tgt) * 100;
  const state = pct >= 100 ? "over" : pct >= 75 ? "near" : "under";
  return { hasTarget: true, spent, target: tgt, remaining, pct, state };
}
