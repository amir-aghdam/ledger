import crypto from "node:crypto";

const IV_LEN = 12;
const TAG_LEN = 16;

export function createCipher(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("AES-256-GCM key must be 32 bytes");
  }
  return {
    encrypt(plaintext) {
      const iv = crypto.randomBytes(IV_LEN);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, ct]);
    },
    decrypt(blob) {
      const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
      const iv = buf.subarray(0, IV_LEN);
      const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
      const ct = buf.subarray(IV_LEN + TAG_LEN);
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
    },
  };
}

// Convenience module-level wrappers used by db.js (key injected there).
export function encrypt(key, plaintext) {
  return createCipher(key).encrypt(plaintext);
}
export function decrypt(key, blob) {
  return createCipher(key).decrypt(blob);
}

// Teller-Signature: t=<unixts>,v1=<hex>[,v1=<hex>...]
// signed_message = `${ts}.${rawBody}`; HMAC-SHA256 keyed by signing secret.
// Reject if ts older than 3 minutes.
export function verifyWebhookSignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const parts = Object.create(null);
  const sigs = [];
  for (const piece of header.split(",")) {
    const eqIdx = piece.indexOf("=");
    if (eqIdx === -1) continue;
    const k = piece.slice(0, eqIdx).trim();
    const v = piece.slice(eqIdx + 1).trim();
    if (k === "t") parts.t = v;
    else if (k === "v1") sigs.push(v);
  }
  if (!parts.t || sigs.length === 0) return false;

  const ts = Number(parts.t);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > 180) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${parts.t}.${rawBody}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");

  let ok = false;
  for (const s of sigs) {
    const sBuf = Buffer.from(s, "hex");
    const match =
      sBuf.length === expectedBuf.length && crypto.timingSafeEqual(sBuf, expectedBuf);
    ok = ok || match;
  }
  return ok;
}
