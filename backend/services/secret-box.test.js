import test from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, deriveBoxKey, encryptSecret } from "./secret-box.js";

const key = deriveBoxKey({ JWT_SECRET: "a-long-stable-secret-for-tests-1234567890" });

test("encrypts and decrypts a TOTP seed", () => {
  const token = encryptSecret("JBSWY3DPEHPK3PXP", key);
  assert.match(token, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.doesNotMatch(token, /JBSWY3DPEHPK3PXP/);
  assert.equal(decryptSecret(token, key), "JBSWY3DPEHPK3PXP");
});

test("the same seed encrypts differently every time (random IV)", () => {
  assert.notEqual(encryptSecret("SEED", key), encryptSecret("SEED", key));
});

test("a wrong key, tampered data or garbage returns null instead of throwing", () => {
  const token = encryptSecret("SEED", key);
  const otherKey = deriveBoxKey({ JWT_SECRET: "a-different-secret-entirely-0987654321" });
  assert.equal(decryptSecret(token, otherKey), null);
  const parts = token.split(".");
  parts[3] = Buffer.from("tampered").toString("base64url");
  assert.equal(decryptSecret(parts.join("."), key), null);
  for (const junk of ["", "nope", "v2.a.b.c", null, undefined]) assert.equal(decryptSecret(junk, key), null);
});

test("MFA_ENCRYPTION_KEY takes priority over JWT_SECRET, and one of them is required", () => {
  const a = deriveBoxKey({ MFA_ENCRYPTION_KEY: "dedicated-key-1234567890", JWT_SECRET: "x".repeat(20) });
  const b = deriveBoxKey({ MFA_ENCRYPTION_KEY: "dedicated-key-1234567890", JWT_SECRET: "y".repeat(20) });
  assert.deepEqual(a, b);
  assert.throws(() => deriveBoxKey({}));
});
