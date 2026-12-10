import test from "node:test";
import assert from "node:assert/strict";
import { buildAdminSecurityControls } from "./security-posture.js";

const byName = (controls, part) => controls.find((c) => c.name.includes(part));

test("everyone enrolled on a real database: all green", () => {
  const c = buildAdminSecurityControls({ privilegedTotal: 2, privilegedEnrolled: 2, auditEvents: 41, embeddedDb: false });
  assert.ok(c.every((x) => x.level === "ok"), JSON.stringify(c));
  assert.match(byName(c, "Two-Step").detail, /All 2 Admin Office and Payroll accounts/);
  assert.match(byName(c, "Audit").detail, /41 events/);
});

test("partial or no enrolment is a warning, never green", () => {
  const partial = byName(buildAdminSecurityControls({ privilegedTotal: 3, privilegedEnrolled: 1, auditEvents: 0, embeddedDb: false }), "Two-Step");
  assert.equal(partial.level, "warn");
  assert.equal(partial.status, "Needs attention");
  assert.match(partial.detail, /Only 1 of 3/);
  const none = byName(buildAdminSecurityControls({ privilegedTotal: 2, privilegedEnrolled: 0, auditEvents: 0, embeddedDb: false }), "Two-Step");
  assert.equal(none.status, "Not set up");
  assert.match(none.detail, /^None of the 2 Admin Office and Payroll accounts/);
  assert.equal(none.level, "warn");
});

test("the in-memory database is reported honestly", () => {
  const c = buildAdminSecurityControls({ privilegedTotal: 1, privilegedEnrolled: 1, auditEvents: 1, embeddedDb: true });
  assert.equal(byName(c, "Database").level, "warn");
  assert.match(byName(c, "Database").detail, /lost when it restarts/);
  assert.equal(byName(c, "Rate Limits").level, "warn");
  assert.match(byName(c, "Audit").detail, /1 event recorded/);
});

test("rows with no data are left out instead of invented", () => {
  const c = buildAdminSecurityControls({ privilegedTotal: 0, privilegedEnrolled: 0, auditEvents: null, embeddedDb: false });
  assert.equal(byName(c, "Two-Step"), undefined);
  assert.equal(byName(c, "Audit"), undefined);
  assert.equal(c.length, 2);
});

test("the authenticator key and password-reset email rows appear, and are warnings when not set up", () => {
  const base = { privilegedTotal: 1, privilegedEnrolled: 1, auditEvents: 1, embeddedDb: false };
  const warn = buildAdminSecurityControls({
    ...base,
    mfaKey: { status: "Shared with login secret", level: "warn", detail: "d1" },
    mail: { status: "Not set up", level: "warn", detail: "d2" },
  });
  assert.equal(byName(warn, "Authenticator Key").level, "warn");
  assert.equal(byName(warn, "Password-Reset Email").status, "Not set up");
  const none = buildAdminSecurityControls(base);
  assert.equal(byName(none, "Authenticator Key"), undefined);
  assert.equal(byName(none, "Password-Reset Email"), undefined);
});
