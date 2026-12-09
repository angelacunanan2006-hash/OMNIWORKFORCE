import test from "node:test";
import assert from "node:assert/strict";
import { base32Decode, base32Encode, generateTotpSecret, otpauthUrl, totpAt, verifyTotp } from "./totp.js";

// RFC 6238 Appendix B: SHA-1 secret is the ASCII string "12345678901234567890".
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
// The RFC lists 8-digit codes; a 6-digit code is the last 6 digits of the same value.
const RFC_VECTORS = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

test("matches the official RFC 6238 test vectors (8 digits)", () => {
  for (const [seconds, expected] of RFC_VECTORS) {
    assert.equal(totpAt(RFC_SECRET, seconds * 1000, { digits: 8 }), expected, `T=${seconds}`);
  }
});

test("matches the RFC 6238 vectors at the 6 digits used by authenticator apps", () => {
  for (const [seconds, expected] of RFC_VECTORS) {
    assert.equal(totpAt(RFC_SECRET, seconds * 1000), expected.slice(-6), `T=${seconds}`);
  }
});

test("base32 round-trips and rejects invalid characters", () => {
  const bytes = Buffer.from("OmniWorkforce-secret!");
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  assert.throws(() => base32Decode("NOT*BASE32"));
});

test("generated secrets are 160-bit base32 and unique", () => {
  const a = generateTotpSecret();
  const b = generateTotpSecret();
  assert.match(a, /^[A-Z2-7]{32}$/);
  assert.notEqual(a, b);
});

test("accepts the current code and one step of clock drift, rejects further drift", () => {
  const now = 1_700_000_000_000;
  const stepMs = 30_000;
  assert.ok(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now), { now }));
  assert.ok(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now - stepMs), { now }));
  assert.ok(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now + stepMs), { now }));
  assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now - 3 * stepMs), { now }), null);
  assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now + 3 * stepMs), { now }), null);
});

test("a code can never be used twice (replay protection)", () => {
  const now = 1_700_000_000_000;
  const code = totpAt(RFC_SECRET, now);
  const step = verifyTotp(RFC_SECRET, code, { now });
  assert.ok(step);
  assert.equal(verifyTotp(RFC_SECRET, code, { now, lastStep: step }), null);
});

test("rejects malformed input without throwing", () => {
  const now = 1_700_000_000_000;
  for (const bad of ["", "12345", "1234567", "abcdef", null, undefined, "12 34 5"]) {
    assert.equal(verifyTotp(RFC_SECRET, bad, { now }), null, String(bad));
  }
  // spaces inside a correctly typed code are tolerated (authenticator apps show "123 456")
  const code = totpAt(RFC_SECRET, now);
  assert.ok(verifyTotp(RFC_SECRET, `${code.slice(0, 3)} ${code.slice(3)}`, { now }));
});

test("otpauth URL is what authenticator apps import", () => {
  const url = otpauthUrl({ issuer: "OmniWorkforce", account: "a@b.ph", secret: "ABCDEFGH" });
  assert.match(url, /^otpauth:\/\/totp\/OmniWorkforce:a%40b\.ph\?/);
  assert.match(url, /secret=ABCDEFGH/);
  assert.match(url, /issuer=OmniWorkforce/);
  assert.match(url, /digits=6/);
  assert.match(url, /period=30/);
});
