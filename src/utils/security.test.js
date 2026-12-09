import test from "node:test";
import assert from "node:assert/strict";
import {
  formatSecret,
  normalizeTotpInput,
  isCompleteTotp,
  normalizeRecoveryInput,
  isCompleteRecoveryCode,
  recoveryCodesFileText,
  describeAuditAction,
  describeOutcome,
  describeAuditDetails,
} from "./security.js";

test("secret is shown in groups of four", () => {
  assert.equal(formatSecret("jbswy3dpehpk3pxp"), "JBSW Y3DP EHPK 3PXP");
  assert.equal(formatSecret("ABCDEF"), "ABCD EF");
  assert.equal(formatSecret(undefined), "");
});

test("verification code input keeps digits only, max 6", () => {
  assert.equal(normalizeTotpInput("123 456"), "123456");
  assert.equal(normalizeTotpInput("12-34-56-78"), "123456");
  assert.equal(normalizeTotpInput("abc"), "");
  assert.equal(isCompleteTotp("123456"), true);
  assert.equal(isCompleteTotp("12345"), false);
  assert.equal(isCompleteTotp("12345a"), false);
});

test("recovery code input is tidied into XXXXX-XXXXX", () => {
  assert.equal(normalizeRecoveryInput("ab12c de34f"), "AB12C-DE34F");
  assert.equal(normalizeRecoveryInput("AB12CDE34F"), "AB12C-DE34F");
  assert.equal(normalizeRecoveryInput("ab12"), "AB12");
  assert.equal(normalizeRecoveryInput("AB12C-DE34F-EXTRA"), "AB12C-DE34F");
  assert.equal(isCompleteRecoveryCode("AB12C-DE34F"), true);
  assert.equal(isCompleteRecoveryCode("AB12CDE34F"), false);
});

test("the recovery file lists every code and explains what to do", () => {
  const text = recoveryCodesFileText(["AAAAA-BBBBB", "CCCCC-DDDDD"], { account: "a@b.co" });
  assert.match(text, /OmniWorkforce recovery codes/);
  assert.match(text, /Account: a@b\.co/);
  assert.match(text, /AAAAA-BBBBB\nCCCCC-DDDDD/);
  assert.match(text, /works once/);
});

test("audit actions read as plain English", () => {
  assert.equal(describeAuditAction("auth.login.success"), "Signed in");
  assert.equal(describeAuditAction("payroll.update"), "Changed payroll record");
  assert.equal(describeAuditAction("applicant.list"), "Viewed list of applicants");
  assert.equal(describeAuditAction("payslip.view_own"), "Viewed own payslip");
  assert.equal(describeAuditAction("payroll_run.status_change"), "Changed payroll run status");
  assert.equal(describeAuditAction("something.new"), "something.new");
  assert.equal(describeAuditAction(""), "Unknown action");
  assert.equal(describeOutcome("denied"), "Blocked");
  assert.equal(describeOutcome("success"), "OK");
});

test("audit notes are readable and hide noise", () => {
  assert.equal(describeAuditDetails({ method: "GET", status: 200 }, "success"), "");
  assert.equal(describeAuditDetails({ method: "PUT", status: 403 }, "denied"), "HTTP 403");
  assert.equal(describeAuditDetails({ mfa: "enrolment_required" }, "success"), "had to set up two-step sign-in");
  assert.equal(describeAuditDetails({ mfa: "recovery_code", recoveryCodesLeft: 7 }, "success"), "with a recovery code · 7 recovery codes left");
  assert.equal(describeAuditDetails({ recoveryCodesLeft: 1 }), "1 recovery code left");
  assert.equal(describeAuditDetails({ method: "totp" }, "failure"), "with an authenticator code");
  assert.equal(describeAuditDetails({ method: "recovery_code" }, "failure"), "with a recovery code");
  assert.equal(describeAuditDetails({ reason: "bad_password" }, "failure"), "wrong password");
  assert.equal(describeAuditDetails({ next: "mfa_challenge" }, "success"), "waiting for the code");
  assert.equal(describeAuditDetails({ accountFound: false }), "no such account");
  assert.equal(describeAuditDetails({ some_field: "x" }), "some field: x");
  assert.equal(describeAuditDetails(null), "");
  assert.equal(describeAuditDetails([1, 2]), "");
  assert.ok(describeAuditDetails({ long: "x".repeat(500) }).length <= 160);
});
