// Map a raw Teller transaction to our DB row shape.
function mapTx(accountId, raw) {
  return {
    account_id: accountId,
    teller_tx_id: raw.id,
    date: raw.date,
    amount: raw.amount,
    status: raw.status,
    type: raw.type ?? null,
    counterparty_name: raw.details?.counterparty?.name ?? null,
    teller_category: raw.details?.category ?? null,
    description: raw.description ?? null,
    raw_json: JSON.stringify(raw),
  };
}

// Pure reconciliation over an injected data-access object `dao`.
// dao: { getTxByTellerId, findTxFuzzy, insertTx, updateTxById }
// accountId: local DB account row id. rawList: array of raw Teller tx.
export function reconcile(dao, accountId, rawList) {
  const stats = { inserted: 0, updated: 0, skippedPending: 0 };
  for (const raw of rawList) {
    if (raw.status !== "posted") {
      stats.skippedPending++;
      continue;
    }
    const mapped = mapTx(accountId, raw);

    const byId = dao.getTxByTellerId(mapped.teller_tx_id);
    if (byId) {
      dao.updateTxById(byId.id, mapped);
      stats.updated++;
      continue;
    }
    const fuzzy = dao.findTxFuzzy({
      accountId,
      amount: mapped.amount,
      date: mapped.date,
      counterpartyName: mapped.counterparty_name,
    });
    if (fuzzy) {
      dao.updateTxById(fuzzy.id, mapped);
      stats.updated++;
      continue;
    }
    dao.insertTx(mapped);
    stats.inserted++;
  }
  return stats;
}

// 10-day lookback from last sync; 24 months on first sync.
function computeStartDate(lastSyncedAt) {
  const d = new Date();
  if (lastSyncedAt) {
    const last = new Date(lastSyncedAt);
    last.setDate(last.getDate() - 10);
    return last.toISOString().slice(0, 10);
  }
  d.setMonth(d.getMonth() - 24);
  return d.toISOString().slice(0, 10);
}

// Orchestrates network + DB for one enrollment. Atomic per enrollment:
// last_synced_at only advances if everything succeeded.
export async function syncEnrollment(enrollmentRow) {
  const [{ config }, db, { listAccounts, listTransactions }] = await Promise.all([
    import("./config.js"),
    import("./db.js"),
    import("./teller.js"),
  ]);
  const accessToken = db.getEnrollmentAccessToken(enrollmentRow);

  // Refresh accounts.
  const apiAccounts = await listAccounts(accessToken);
  for (const a of apiAccounts) {
    db.upsertAccount({
      enrollmentId: enrollmentRow.id,
      tellerAccountId: a.id,
      name: a.name,
      type: a.type,
      subtype: a.subtype,
      lastFour: a.last_four,
    });
  }

  // Derive institution name from the accounts API (it's account.institution.name,
  // per examples-master/static/index.js:91). Only set it once if not already known.
  if (!enrollmentRow.institution_name && apiAccounts[0]?.institution?.name) {
    db.setEnrollmentInstitution(enrollmentRow.id, apiAccounts[0].institution.name);
  }

  const startDate = computeStartDate(enrollmentRow.last_synced_at);
  const totals = { inserted: 0, updated: 0, skippedPending: 0 };

  for (const a of apiAccounts) {
    const localAccount = db.getAccountByTellerId(a.id);
    // Paginate the window if it exceeds `count`.
    let fromId;
    const seen = new Set();
    /* eslint-disable no-constant-condition */
    while (true) {
      const batch = await listTransactions(accessToken, a.id, {
        startDate,
        count: 250,
        fromId,
      });
      if (!Array.isArray(batch) || batch.length === 0) break;
      const stats = db.inTransaction(() => reconcile(db, localAccount.id, batch));
      totals.inserted += stats.inserted;
      totals.updated += stats.updated;
      totals.skippedPending += stats.skippedPending;

      const last = batch[batch.length - 1];
      if (batch.length < 250 || seen.has(last.id)) break;
      seen.add(last.id);
      fromId = last.id; // paginate backward to older transactions
    }
  }

  db.setEnrollmentSynced(enrollmentRow.id, new Date().toISOString());
  return totals;
}
