import test from "node:test";
import assert from "node:assert/strict";
import {
  allowDemoPasswords,
  isHostedDeployment,
  isPublicSetupClaimAllowed,
  pickSeedPassword,
  usableEnvPassword,
} from "./seed-policy.js";

const LOCAL = {};
const VERCEL = { VERCEL: "1" };
const VERCEL_DEMO = { VERCEL: "1", ALLOW_DEMO_ACCOUNTS: "true" };

test("hosted deployment is detected from VERCEL only", () => {
  assert.equal(isHostedDeployment(LOCAL), false);
  assert.equal(isHostedDeployment(VERCEL), true);
  assert.equal(isHostedDeployment({ VERCEL: "" }), false);
});

test("demo passwords are allowed locally but blocked on Vercel unless opted in", () => {
  assert.equal(allowDemoPasswords(LOCAL), true);
  assert.equal(allowDemoPasswords(VERCEL), false);
  assert.equal(allowDemoPasswords({ VERCEL: "1", ALLOW_DEMO_ACCOUNTS: "false" }), false);
  assert.equal(allowDemoPasswords(VERCEL_DEMO), true);
  assert.equal(allowDemoPasswords({ VERCEL: "1", ALLOW_DEMO_ACCOUNTS: " TRUE " }), true);
});

test("a hosted site never starts accounts with the 'test' password by default", () => {
  assert.equal(pickSeedPassword({ explicitSeedPassword: "test", env: VERCEL }), "");
});

test("local development keeps the demo password", () => {
  assert.equal(pickSeedPassword({ explicitSeedPassword: "test", env: LOCAL }), "test");
});

test("an owner-chosen env password always wins, including on Vercel", () => {
  assert.equal(
    pickSeedPassword({ envPassword: "Str0ng-owner-pass", explicitSeedPassword: "test", env: VERCEL }),
    "Str0ng-owner-pass"
  );
});

test("the explicit opt-in lets a hosted demo site keep demo passwords", () => {
  assert.equal(pickSeedPassword({ explicitSeedPassword: "test", env: VERCEL_DEMO }), "test");
});

test("short or placeholder env passwords are rejected", () => {
  assert.equal(usableEnvPassword("short"), "");
  assert.equal(usableEnvPassword("MY_ADMIN_PASSWORD"), "");
  assert.equal(usableEnvPassword("CHANGE_ME_please"), "");
  assert.equal(usableEnvPassword("<your password>"), "");
  assert.equal(usableEnvPassword("  Real-passw0rd!  "), "Real-passw0rd!");
});

test("public first-run claiming is closed on hosted deployments", () => {
  assert.equal(isPublicSetupClaimAllowed(LOCAL), true);
  assert.equal(isPublicSetupClaimAllowed(VERCEL), false);
});
