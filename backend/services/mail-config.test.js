import test from "node:test";
import assert from "node:assert/strict";
import { assessMail, mailStatus } from "./mail-config.js";

const full = {
  SMTP_HOST: "smtp.example.test",
  SMTP_USER: "mailer",
  SMTP_PASS: "pw-value-123",
  SMTP_FROM: "OmniWorkforce <no-reply@example.test>",
  PASSWORD_RESET_URL: "https://app.example.test",
};

test("all settings present means mail is set up (port defaults to 587)", () => {
  assert.deepEqual(mailStatus(full), { configured: true, missing: [] });
  assert.equal(assessMail(full).level, "ok");
});

test("each missing part is reported by plain name", () => {
  assert.deepEqual(mailStatus({}).missing, ["mail server", "reset link address"]);
  assert.deepEqual(mailStatus({ ...full, SMTP_PASS: "  " }).missing, ["mail server"]);
  assert.deepEqual(mailStatus({ ...full, PASSWORD_RESET_URL: "" }).missing, ["reset link address"]);
  assert.deepEqual(mailStatus({ ...full, SMTP_PORT: "99999" }).missing, ["mail server"]);
  assert.deepEqual(mailStatus({ ...full, SMTP_PORT: "abc" }).missing, ["mail server"]);
});

test("the Admin-facing sentence is a warning, names what is missing, and never leaks a value or variable name", () => {
  const warn = assessMail({ SMTP_HOST: "smtp.example.test", SMTP_PASS: "pw-value-123" });
  assert.equal(warn.level, "warn");
  assert.equal(warn.status, "Not set up");
  assert.match(warn.detail, /missing: mail server and reset link address/);
  const dump = JSON.stringify([warn, assessMail(full)]);
  assert.equal(/pw-value-123|smtp\.example\.test|SMTP_|PASSWORD_RESET_URL/.test(dump), false);
});
