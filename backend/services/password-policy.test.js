import test from "node:test";
import assert from "node:assert/strict";
import { MIN_PASSWORD_LENGTH, validatePassword } from "./password-policy.js";

test("short passwords are refused and the minimum is stated", () => {
  assert.match(validatePassword("Ab1!xyz"), new RegExp(String(MIN_PASSWORD_LENGTH)));
  assert.match(validatePassword(undefined), /at least/);
  assert.match(validatePassword(12345678901234), /at least/);
});

test("overlong passwords are refused", () => {
  assert.match(validatePassword("a1".repeat(70)), /128 characters or fewer/);
});

test("passwords attackers try first are refused, even with a small disguise", () => {
  for (const bad of ["password123", "Password123", "PASSWORD-123", "pass word 1234", "qwerty123", "OmniWorkforce2026", "omni-workforce-123", "Admin123!!"]) {
    // These may fail on length or commonness; what matters is that none is accepted.
    assert.ok(validatePassword(bad), `${bad} should be refused`);
  }
  assert.match(validatePassword("Password1234"), /too common/);
  assert.match(validatePassword("Qwerty-123"), /too common|at least/);
});

test("repeated and keyboard-run passwords are refused", () => {
  assert.match(validatePassword("aaaaaaaaaaaa"), /pattern/);
  assert.match(validatePassword("1234567890"), /pattern/);
  assert.match(validatePassword("qwertyuiopasdf"), /pattern|too common/);
});

test("a password built from the person's email name is refused", () => {
  assert.match(validatePassword("jdelacruz-2026-x", { email: "jdelacruz@company.ph" }), /email name/);
  assert.equal(validatePassword("river-lamp-stone-47", { email: "jdelacruz@company.ph" }), null);
  // Very short email names are not used for matching, so they cannot reject everything.
  assert.equal(validatePassword("river-lamp-stone-47", { email: "jo@company.ph" }), null);
});

test("long, ordinary passphrases and random strings are accepted", () => {
  for (const good of ["river-lamp-stone-47", "correct horse battery staple", "Sup3r-secret-pass", "k9#Vq2!mTz4w"]) {
    assert.equal(validatePassword(good), null, good);
  }
});
