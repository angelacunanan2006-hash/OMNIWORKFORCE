import test from "node:test";
import assert from "node:assert/strict";
import {
  findRecoveryCodeIndex,
  generateRecoveryCodes,
  hashRecoveryCode,
  mfaEncryptionKeyAvailable,
  mfaRequiredForRole,
} from "./mfa.js";

const ADMIN = "Admin Office";
const PAYROLL = "Payroll Officers";
const HR = "Recruiters & HR";
const EMPLOYEE = "Agent/Employee";
const HOSTED = { VERCEL: "1" };

test("on a hosted site with a persistent database, Admin and Payroll must use MFA", () => {
  assert.equal(mfaRequiredForRole(ADMIN, { env: HOSTED, isEmbedded: false }), true);
  assert.equal(mfaRequiredForRole(PAYROLL, { env: HOSTED, isEmbedded: false }), true);
  assert.equal(mfaRequiredForRole(HR, { env: HOSTED, isEmbedded: false }), false);
  assert.equal(mfaRequiredForRole(EMPLOYEE, { env: HOSTED, isEmbedded: false }), false);
});

test("the throw-away in-memory demo database and local development do not force MFA", () => {
  assert.equal(mfaRequiredForRole(ADMIN, { env: HOSTED, isEmbedded: true }), false);
  assert.equal(mfaRequiredForRole(ADMIN, { env: {}, isEmbedded: false }), false);
});

test("REQUIRE_MFA overrides the default in both directions", () => {
  assert.equal(mfaRequiredForRole(ADMIN, { env: { REQUIRE_MFA: "true" }, isEmbedded: true }), true);
  assert.equal(mfaRequiredForRole(HR, { env: { REQUIRE_MFA: "true" } }), false);
  assert.equal(mfaRequiredForRole(HR, { env: { REQUIRE_MFA: "all" } }), true);
  assert.equal(mfaRequiredForRole(ADMIN, { env: { ...HOSTED, REQUIRE_MFA: "false" } }), false);
});

test("enrolment needs a stable encryption key", () => {
  assert.equal(mfaEncryptionKeyAvailable({}), false);
  assert.equal(mfaEncryptionKeyAvailable({ JWT_SECRET: "stable-secret" }), true);
  assert.equal(mfaEncryptionKeyAvailable({ JWT_SECRET: "random", JWT_SECRET_EPHEMERAL: "1" }), false);
  assert.equal(mfaEncryptionKeyAvailable({ JWT_SECRET: "random", JWT_SECRET_EPHEMERAL: "1", MFA_ENCRYPTION_KEY: "dedicated-key-1234567890" }), true);
  assert.equal(mfaEncryptionKeyAvailable({ MFA_ENCRYPTION_KEY: "short" }), false);
});

test("recovery codes are unique, easy to type, and stored only as salted hashes", () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  for (const c of codes) assert.match(c, /^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/);
  const stored = codes.map((c) => hashRecoveryCode(c));
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(codes[0].slice(0, 5)));
  assert.notEqual(stored[0].salt, stored[1].salt);
});

test("a recovery code is found regardless of case or dashes, and wrong codes are not", () => {
  const codes = generateRecoveryCodes(3);
  const stored = codes.map((c) => hashRecoveryCode(c));
  assert.equal(findRecoveryCodeIndex(stored, codes[1]), 1);
  assert.equal(findRecoveryCodeIndex(stored, codes[2].toLowerCase().replace("-", " ")), 2);
  assert.equal(findRecoveryCodeIndex(stored, "AAAAA-AAAAA"), -1);
  assert.equal(findRecoveryCodeIndex(stored, ""), -1);
  assert.equal(findRecoveryCodeIndex(null, codes[0]), -1);
});
