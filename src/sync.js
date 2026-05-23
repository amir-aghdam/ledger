// Map a raw Teller transaction to our DB row shape (camelCase = db.js named params).
function mapTx(accountId, raw) {
  return {
    accountId,
    tellerTxId: raw.id,
    date: raw.date,
    amount: raw.amount,
    status: raw.status,
    type: raw.type ?? null,
    counterpartyName: raw.details?.counterparty?.name ?? null,
    tellerCategory: raw.details?.category ?? null,
    description: raw.description ?? null,
    rawJson: JSON.stringify(raw),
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

    const byId = dao.getTxByTellerId(mapped.tellerTxId);
    if (byId) {
      dao.updateTxById(byId.id, mapped);
      stats.updated++;
      continue;
    }
    // Fuzzy dedupe only when we have a counterparty name to disambiguate — otherwise
    // same-amount recurring transactions (rent, subscriptions) within the date window
    // would falsely merge. Without a counterparty, prefer inserting a new row.
    const fuzzy = mapped.counterpartyName
      ? dao.findTxFuzzy({
          accountId,
          amount: mapped.amount,
          date: mapped.date,
          counterpartyName: mapped.counterpartyName,
        })
      : null;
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

// 10-day lookback from last sync; 24 months on first sync. All math in UTC so it
// matches toISOString() output regardless of server timezone.
function computeStartDate(lastSyncedAt) {
  const d = new Date();
  if (lastSyncedAt) {
    const last = new Date(lastSyncedAt);
    last.setUTCDate(last.getUTCDate() - 10);
    return last.toISOString().slice(0, 10);
  }
  d.setUTCMonth(d.getUTCMonth() - 24);
  return d.toISOString().slice(0, 10);
}

// Orchestrates network + DB for one enrollment. Each account's batch is committed in
// its own SQLite transaction (not one transaction for the whole enrollment). If a later
// account fails, earlier accounts' rows stay committed but last_synced_at is NOT advanced,
// so the next run safely re-reconciles them (upserts are idempotent). Eventually consistent.
export async function syncEnrollment(enrollmentRow) {
  const [db, { listAccounts, listTransactions, listBalances }] = await Promise.all([
    import("./db.js"),
    import("./teller.js"),
  ]);
  const accessToken = db.getEnrollmentAccessToken(enrollmentRow);

  // Refresh accounts.
  const apiAccounts = await listAccounts(accessToken);
  for (const a of apiAccounts) {
    const localId = db.upsertAccount({
      enrollmentId: enrollmentRow.id,
      tellerAccountId: a.id,
      name: a.name,
      type: a.type,
      subtype: a.subtype,
      lastFour: a.last_four,
    });
    // Balances are best-effort: a failure here must not abort the transaction sync.
    try {
      const bal = await listBalances(accessToken, a.id);
      db.upsertBalance({ accountId: localId, ledger: bal?.ledger, available: bal?.available });
      if (a.type === "credit" && bal?.ledger != null && bal?.available != null) {
        const hint = (parseFloat(bal.ledger) + parseFloat(bal.available)).toFixed(2);
        db.upsertCardLimitHint({ accountId: localId, tellerHint: hint });
      }
    } catch (err) {
      console.error(`balance fetch failed for account ${a.id}:`, err.message);
    }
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
      if (batch.length < 250) break;        // last page
      if (fromId === last.id) break;        // cursor didn't advance — stop, never loop forever
      fromId = last.id;                     // paginate backward to older transactions
    }
  }

  db.setEnrollmentSynced(enrollmentRow.id, new Date().toISOString());
  return totals;
}
