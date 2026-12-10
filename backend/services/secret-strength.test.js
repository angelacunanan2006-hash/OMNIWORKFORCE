import test from "node:test";
import assert from "node:assert/strict";
import { assessServerSecrets } from "./secret-strength.js";

const strong = "k3J9xQ7vW2mP8rT5yB1nZ6cL4hD0fGaS";

test("a long random secret is reported as strong, with or without a separate authenticator key", () => {
  const a = assessServerSecrets({ JWT_SECRET: strong });
  assert.equal(a.level, "ok");
  assert.match(a.detail, /separate key/);
  const b = assessServerSecrets({ JWT_SECRET: strong, MFA_ENCRYPTION_KEY: strong.split("").reverse().join("") });
  assert.equal(b.level, "ok");
  assert.match(b.detail, /its own separate key/);
});

test("missing, temporary, short, placeholder and repetitive secrets are all warnings", () => {
  assert.equal(assessServerSecrets({}).status, "Missing");
  assert.equal(assessServerSecrets({ JWT_SECRET: strong, JWT_SECRET_EPHEMERAL: "1" }).status, "Missing");
  for (const weak of ["secret", "short-secret-123", "CHANGE_ME_please_use_a_long_value_now", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "abababababababababababababababab"]) {
    const r = assessServerSecrets({ JWT_SECRET: weak });
    assert.equal(r.level, "warn", weak);
    assert.equal(r.status, "Too weak", weak);
  }
});

test("the assessment never contains the secret or any variable name", () => {
  const dump = JSON.stringify([assessServerSecrets({ JWT_SECRET: strong }), assessServerSecrets({ JWT_SECRET: "weak" }), assessServerSecrets({})]);
  assert.equal(dump.includes(strong), false);
  assert.equal(/JWT_SECRET|MFA_ENCRYPTION_KEY/.test(dump), false);
});

test("the authenticator key is only 'separate' when it is long, random and its own value", async () => {
  const { assessMfaKey } = await import("./secret-strength.js");
  assert.equal(assessMfaKey({ MFA_ENCRYPTION_KEY: strong.split("").reverse().join("") }).level, "ok");
  for (const env of [{}, { MFA_ENCRYPTION_KEY: "short" }, { MFA_ENCRYPTION_KEY: "CHANGE_ME_please_use_a_long_value_now" }, { MFA_ENCRYPTION_KEY: "a".repeat(40) }]) {
    const r = assessMfaKey(env);
    assert.equal(r.level, "warn", JSON.stringify(env));
    assert.equal(r.status, "Shared with login secret");
  }
  const dump = JSON.stringify([assessMfaKey({ MFA_ENCRYPTION_KEY: strong }), assessMfaKey({})]);
  assert.equal(dump.includes(strong) || /MFA_ENCRYPTION_KEY|JWT_SECRET/.test(dump), false);
});
