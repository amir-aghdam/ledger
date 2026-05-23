// Pure aggregation implementing the Sign Logic (see spec). No I/O.

const round2 = (n) => Math.round(n * 100) / 100;

// Classify one row into income / spending / payment (excluded) contributions.
// Returns { income, spending } numeric deltas for this row.
function classify(row) {
  const amt = parseFloat(row.amount);
  if (!Number.isFinite(amt)) return { income: 0, spending: 0 };
  if (row.account_type === "credit") {
    // positive = charge (spending); negative = payment/credit (excluded)
    return amt > 0 ? { income: 0, spending: amt } : { income: 0, spending: 0 };
  }
  // depository (and anything non-credit): positive = income; negative = spending
  return amt >= 0 ? { income: amt, spending: 0 } : { income: 0, spending: -amt };
}

// rows: [{ amount, teller_category, account_type, account_name }]
export function summarize(rows) {
  let income = 0;
  let spending = 0;
  const catMap = new Map();      // category -> spending total
  const acctMap = new Map();     // accountName -> { income, spending }

  for (const r of rows) {
    const { income: ri, spending: rs } = classify(r);
    income += ri;
    spending += rs;

    if (rs > 0) {
      const cat = r.teller_category || "uncategorized";
      catMap.set(cat, (catMap.get(cat) || 0) + rs);
    }
    const an = r.account_name || "Unknown";
    const cur = acctMap.get(an) || { income: 0, spending: 0 };
    cur.income += ri;
    cur.spending += rs;
    acctMap.set(an, cur);
  }

  const byCategory = [...catMap.entries()]
    .map(([category, total]) => ({ category, total: round2(total) }))
    .sort((a, b) => b.total - a.total);

  const byAccount = [...acctMap.entries()]
    .map(([accountName, v]) => ({
      accountName,
      income: round2(v.income),
      spending: round2(v.spending),
      net: round2(v.income - v.spending),
    }))
    .sort((a, b) => a.accountName.localeCompare(b.accountName));

  return {
    income: round2(income),
    spending: round2(spending),
    net: round2(income - spending),
    byCategory,
    byAccount,
  };
}

// cards: [{ account_id, account_name, last_four, ledger, manual_limit, teller_hint }]
export function utilization(cards) {
  const out = cards.map((c) => {
    const balance = c.ledger != null ? Math.abs(parseFloat(c.ledger)) : 0;
    let limit = null;
    let limitSource = "none";
    if (c.manual_limit != null) {
      limit = parseFloat(c.manual_limit);
      limitSource = "manual";
    } else if (c.teller_hint != null) {
      limit = parseFloat(c.teller_hint);
      limitSource = "hint";
    }
    const pct = limit && limit > 0 ? round2((balance / limit) * 100) : null;
    return {
      accountId: c.account_id,
      accountName: c.account_name,
      lastFour: c.last_four ?? null,
      balance: round2(balance),
      limit: limit != null ? round2(limit) : null,
      limitSource,
      pct,
    };
  });

  const withLimit = out.filter((c) => c.limit != null && c.limit > 0);
  const totBal = withLimit.reduce((s, c) => s + c.balance, 0);
  const totLim = withLimit.reduce((s, c) => s + c.limit, 0);
  const overall = {
    balance: round2(totBal),
    limit: round2(totLim),
    pct: totLim > 0 ? round2((totBal / totLim) * 100) : null,
  };

  return { cards: out, overall };
}
