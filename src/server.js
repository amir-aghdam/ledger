import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { config } from "./config.js";
import * as db from "./db.js";
import { verifyWebhookSignature } from "./crypto.js";
import { syncEnrollment } from "./sync.js";
import { summarize, utilization } from "./aggregate.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Shared-secret guard for all non-webhook API routes.
function requireSecret(req, res, next) {
  const auth = req.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || token !== config.apiSharedSecret) {
    return res.status(401).json({ error: "unauthorized" });
  }
  next();
}

export function createServer() {
  const app = express();

  // Webhook needs the raw body for signature verification — register BEFORE json parser.
  app.post(
    "/webhooks/teller",
    express.raw({ type: "*/*" }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        return res.status(400).json({ error: "missing body" });
      }
      const raw = req.body.toString("utf8");
      const sig = req.get("teller-signature");
      if (!verifyWebhookSignature(raw, sig, config.webhookSecret)) {
        return res.status(401).json({ error: "bad signature" });
      }
      let event;
      try {
        event = JSON.parse(raw);
      } catch {
        return res.status(400).json({ error: "invalid json" });
      }

      // Ack fast; process known events.
      res.status(200).json({ ok: true });

      try {
        if (event.type === "enrollment.disconnected") {
          const enrId = event.payload?.enrollment_id;
          if (enrId) db.setEnrollmentStatus(enrId, "disconnected");
        } else if (event.type === "transactions.processed") {
          const enrId = event.payload?.enrollment_id;
          const enr = enrId ? db.getEnrollmentByTellerId(enrId) : null;
          if (enr) await syncEnrollment(enr);
        }
      } catch (err) {
        console.error("webhook processing error:", err);
      }
    }
  );

  app.use(express.json());

  // Store a new enrollment from the Connect page, then do the first sync.
  app.post("/enrollments", requireSecret, async (req, res) => {
    const { accessToken, enrollmentId } = req.body || {};
    if (!accessToken || !enrollmentId) {
      return res.status(400).json({ error: "accessToken and enrollmentId required" });
    }
    // institutionName is null at first; syncEnrollment fills it from the accounts API.
    db.upsertEnrollment({ tellerEnrollmentId: enrollmentId, accessToken, institutionName: null });
    const enr = db.getEnrollmentByTellerId(enrollmentId);
    try {
      const totals = await syncEnrollment(enr);
      res.json({ ok: true, totals });
    } catch (err) {
      console.error("initial sync failed:", err);
      res.status(502).json({ ok: false, error: "sync failed", detail: String(err.message || err) });
    }
  });

  app.get("/transactions", requireSecret, (req, res) => {
    const month = req.query.month; // 'YYYY-MM' optional
    if (month && !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: "month must be YYYY-MM" });
    }
    res.json(db.listTransactions({ month }));
  });

  app.post("/sync/:enrollmentId", requireSecret, async (req, res) => {
    const enr = db.getEnrollmentByTellerId(req.params.enrollmentId);
    if (!enr) return res.status(404).json({ error: "enrollment not found" });
    try {
      const totals = await syncEnrollment(enr);
      res.json({ ok: true, totals });
    } catch (err) {
      res.status(502).json({ ok: false, error: String(err.message || err) });
    }
  });

  app.get("/summary", requireSecret, (req, res) => {
    const month = req.query.month;
    if (month && !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: "month must be YYYY-MM" });
    }
    const months = db.listMonths();
    const target = month || months[0] || new Date().toISOString().slice(0, 7);
    const rows = db.listMonthRowsWithType(target);
    const s = summarize(rows);
    res.json({ month: target, months, ...s });
  });

  app.get("/utilization", requireSecret, (_req, res) => {
    const cards = db.listCreditCardsWithBalances();
    res.json(utilization(cards));
  });

  app.post("/card-limits", requireSecret, (req, res) => {
    const { accountId, limit } = req.body || {};
    if (accountId == null || limit == null || isNaN(parseFloat(limit))) {
      return res.status(400).json({ error: "accountId and numeric limit required" });
    }
    db.setManualCardLimit({ accountId, manualLimit: String(limit) });
    res.json(utilization(db.listCreditCardsWithBalances()));
  });

  app.post("/balances/refresh", requireSecret, async (_req, res) => {
    const enrollments = db.listActiveEnrollments();
    let refreshed = 0;
    for (const enr of enrollments) {
      try {
        await syncEnrollment(enr); // re-runs accounts+balances+tx; idempotent
        refreshed++;
      } catch (err) {
        console.error("refresh failed for enrollment", enr.id, err.message);
      }
    }
    res.json({ ok: true, enrollmentsRefreshed: refreshed });
  });

  // Monthly spending targets
  app.get("/target", requireSecret, (req, res) => {
    const { month } = req.query;
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: "month must be YYYY-MM" });
    }
    const row = db.getTarget(month);
    res.json({ month, target: row ? Number(row.target_amount) : null });
  });

  app.post("/target", requireSecret, (req, res) => {
    const { month, amount } = req.body || {};
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: "month must be YYYY-MM" });
    }
    const num = parseFloat(amount);
    if (isNaN(num) || num <= 0) {
      return res.status(400).json({ error: "amount must be numeric and > 0" });
    }
    db.setTarget({ month, amount: String(num) });
    res.json({ month, target: num });
  });

  // Expose minimal client config to the Connect page (NOT the shared secret).
  app.get("/config.json", (_req, res) => {
    res.json({ tellerAppId: config.tellerAppId, tellerEnv: config.tellerEnv });
  });

  // Root serves the Connect page (the v1 "app").
  app.get("/", (_req, res) => {
    res.sendFile(join(__dirname, "..", "public", "connect.html"));
  });

  app.use(express.static(join(__dirname, "..", "public")));

  return app;
}
