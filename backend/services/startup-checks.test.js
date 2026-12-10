import test from "node:test";
import assert from "node:assert/strict";
import { isProduction, startupWarnings } from "./startup-checks.js";

const strong = "k3J9xQ7vW2mP8rT5yB1nZ6cL4hD0fGaS";
const complete = {
  JWT_SECRET: strong,
  MFA_ENCRYPTION_KEY: strong.split("").reverse().join(""),
  SMTP_HOST: "smtp.example.test",
  SMTP_USER: "u",
  SMTP_PASS: "p",
  SMTP_FROM: "a@example.test",
  PASSWORD_RESET_URL: "https://app.example.test",
};

test("a fully configured server starts without warnings", () => {
  assert.deepEqual(startupWarnings(complete), []);
});

test("each missing production setting produces its own plain warning, and no secret is printed", () => {
  const warnings = startupWarnings({ JWT_SECRET: strong });
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /^Authenticator key: Shared with login secret/);
  assert.match(warnings[1], /^Password-reset email: Not set up/);
  assert.equal(JSON.stringify(warnings).includes(strong), false);
  assert.match(startupWarnings({})[0], /^Login signing secret: Missing/);
});

test("warnings are only for production-like environments", () => {
  assert.equal(isProduction({ VERCEL: "1" }), true);
  assert.equal(isProduction({ NODE_ENV: "production" }), true);
  assert.equal(isProduction({}), false);
});
