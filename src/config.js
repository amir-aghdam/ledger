import { readFileSync, existsSync } from "node:fs";

// Minimal .env loader (no dependency). Lines like KEY=value; ignores # comments.
function loadDotEnv(path = ".env") {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv();

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const TELLER_ENV = process.env.TELLER_ENV || "sandbox";
if (!["sandbox", "development", "production"].includes(TELLER_ENV)) {
  throw new Error(`Invalid TELLER_ENV: ${TELLER_ENV}`);
}

const encKeyHex = required("TOKEN_ENC_KEY");
if (!/^[0-9a-fA-F]{64}$/.test(encKeyHex)) {
  throw new Error("TOKEN_ENC_KEY must be 64 hex chars (32 bytes)");
}

// mTLS cert only required outside sandbox.
const needsCert = TELLER_ENV !== "sandbox";

export const config = {
  tellerEnv: TELLER_ENV,
  tellerAppId: process.env.TELLER_APP_ID || "",
  tellerCertPath: process.env.TELLER_CERT_PATH || "",
  tellerKeyPath: process.env.TELLER_KEY_PATH || "",
  needsCert,
  tokenEncKey: Buffer.from(encKeyHex, "hex"),
  apiSharedSecret: required("API_SHARED_SECRET"),
  webhookSecret: process.env.TELLER_WEBHOOK_SECRET || "",
  databasePath: process.env.DATABASE_PATH || "./data/finance.db",
  port: Number(process.env.PORT || 4000),
  tellerApiBase: "https://api.teller.io",
};

if (needsCert) {
  if (!existsSync(config.tellerCertPath) || !existsSync(config.tellerKeyPath)) {
    throw new Error(
      `TELLER_ENV=${TELLER_ENV} requires TELLER_CERT_PATH and TELLER_KEY_PATH to point to existing files`
    );
  }
}
