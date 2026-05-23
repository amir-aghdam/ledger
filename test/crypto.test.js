import { test } from "node:test";
import assert from "node:assert/strict";
import { createCipher, encrypt, decrypt, verifyWebhookSignature } from "../src/crypto.js";
import crypto from "node:crypto";

const key = crypto.randomBytes(32);

test("encrypt then decrypt round-trips", () => {
  const c = createCipher(key);
  const blob = c.encrypt("token_abc123");
  assert.equal(c.decrypt(blob), "token_abc123");
});

test("decrypt fails on tampered ciphertext", () => {
  const c = createCipher(key);
  const blob = c.encrypt("token_abc123");
  blob[blob.length - 1] ^= 0xff; // flip a byte
  assert.throws(() => c.decrypt(blob));
});

test("verifyWebhookSignature accepts a correct signature", () => {
  const secret = "whsec_test";
  const body = '{"id":"wh_1","type":"webhook.test"}';
  const ts = Math.floor(Date.now() / 1000).toString();
  const sig = crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  const header = `t=${ts},v1=${sig}`;
  assert.equal(verifyWebhookSignature(body, header, secret), true);
});

test("verifyWebhookSignature rejects a wrong signature", () => {
  const ts = Math.floor(Date.now() / 1000).toString();
  const header = `t=${ts},v1=deadbeef`;
  assert.equal(verifyWebhookSignature("{}", header, "whsec_test"), false);
});

test("verifyWebhookSignature rejects a stale timestamp (>3 min)", () => {
  const secret = "whsec_test";
  const body = "{}";
  const ts = (Math.floor(Date.now() / 1000) - 60 * 5).toString(); // 5 min old
  const sig = crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  const header = `t=${ts},v1=${sig}`;
  assert.equal(verifyWebhookSignature(body, header, secret), false);
});

test("decrypt fails on tampered auth tag", () => {
  const c = createCipher(key);
  const blob = c.encrypt("token_abc123");
  blob[12] ^= 0xff; // flip first byte of the 16-byte auth tag (bytes 12..27)
  assert.throws(() => c.decrypt(blob));
});

test("decrypt with wrong key throws", () => {
  const c1 = createCipher(crypto.randomBytes(32));
  const c2 = createCipher(crypto.randomBytes(32));
  assert.throws(() => c2.decrypt(c1.encrypt("token_abc123")));
});
