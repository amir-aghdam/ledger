// test/fixtures/transactions.js
// Minimal Teller-shaped transactions for reconciliation tests.
export function tx({ id, date, amount, status = "posted", category = "general", counterparty = "STARBUCKS", type = "card_payment" }) {
  return {
    id,
    account_id: "acc_1",
    date,
    amount,
    status,
    type,
    description: counterparty ? `${counterparty} purchase` : "purchase",
    details: {
      processing_status: "complete",
      category,
      counterparty: counterparty !== null ? { name: counterparty, type: "organization" } : { name: null, type: "organization" },
    },
  };
}
