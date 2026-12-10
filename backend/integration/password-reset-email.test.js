/**
 * "Forgot password" must be honest about email:
 *  - if the server cannot send email, it says so (the same answer for every address) instead of
 *    claiming a link was sent;
 *  - if it can, the request waits for the mail server before answering (so a serverless host cannot
 *    cut the send off), and a failed send is audited but gets the same neutral reply.
 * The mail server is replaced by a stand-in, so nothing is really sent.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/password-reset-email.test.js
 */
import test, { after, before, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
delete process.env.GEMINI_API_KEY;
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.ADMIN_INITIAL_PASSWORD;
delete process.env.STAFF_INITIAL_PASSWORD;
for (const name of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "PASSWORD_RESET_URL"]) delete process.env[name];
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

const mail = { sent: [], failNext: false, slowMs: 0 };
const sendMail = async (message) => {
  if (mail.slowMs) await new Promise((resolve) => setTimeout(resolve, mail.slowMs));
  if (mail.failNext) throw new Error("stand-in mail server is down");
  mail.sent.push(message);
};
const createTransport = () => ({ sendMail });
mock.module("nodemailer", { defaultExport: { createTransport }, namedExports: { createTransport } });

const app = (await import("../../api/index.js")).default;
const db = (await import("../config/db.js")).default;

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.5.0.${ipCounter++}`;
const EMAIL = "hr@omniworkforce.ph";

function configureMail() {
  Object.assign(process.env, {
    SMTP_HOST: "smtp.stand-in.test",
    SMTP_PORT: "587",
    SMTP_USER: "mailer",
    SMTP_PASS: "stand-in-password",
    SMTP_FROM: "OmniWorkforce <no-reply@stand-in.test>",
    PASSWORD_RESET_URL: "https://app.stand-in.test",
  });
}
function removeMail() {
  for (const name of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "PASSWORD_RESET_URL"]) delete process.env[name];
}

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
});
after(() => server?.close());

async function forgot(email) {
  const res = await fetch(`${base}/api/users/password/forgot`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": freshIp() },
    body: JSON.stringify({ email }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const tokenCount = async () => (await db.query("SELECT count(*)::int AS n FROM password_reset_tokens")).rows[0].n;
async function waitForAudit(action, timeoutMs = 3000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { rows } = await db.query("SELECT * FROM audit_logs WHERE action = $1 ORDER BY id DESC LIMIT 1", [action]);
    if (rows[0]) return rows[0];
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no audit entry ${action}`);
}

test("without mail settings the answer is honest, and identical for every address", async () => {
  removeMail();
  const before = await tokenCount();
  const real = await forgot(EMAIL);
  const unknown = await forgot("nobody.at.all@omniworkforce.ph");
  for (const answer of [real, unknown]) {
    assert.equal(answer.status, 503);
    assert.equal(answer.body.code, "mail-not-configured");
    assert.match(answer.body.error, /ask an Admin Office account/i);
    assert.doesNotMatch(answer.body.error, /will be sent shortly/);
  }
  assert.equal(real.body.error, unknown.body.error, "no way to tell which accounts exist");
  assert.equal(await tokenCount(), before, "no reset link was created that nobody can receive");
  const logged = await waitForAudit("auth.password_reset.unavailable");
  assert.equal(logged.outcome, "failure");
});

test("a half-configured server (no reset link address) is treated as not set up", async () => {
  configureMail();
  delete process.env.PASSWORD_RESET_URL;
  assert.equal((await forgot(EMAIL)).status, 503);
  removeMail();
});

test("with mail settings the request waits for the send, then answers neutrally", async () => {
  configureMail();
  mail.sent.length = 0;
  mail.failNext = false;
  mail.slowMs = 150;
  const answer = await forgot(EMAIL);
  assert.equal(answer.status, 200);
  assert.match(answer.body.message, /If an account exists/);
  assert.equal(mail.sent.length, 1, "the email had already been handed to the mail server when the answer arrived");
  assert.equal(mail.sent[0].to, EMAIL);
  assert.match(mail.sent[0].text, /^.*\n\nUse this one-time link within 30 minutes: https:\/\/app\.stand-in\.test\/\?/m);

  const unknown = await forgot("nobody.at.all@omniworkforce.ph");
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.message, answer.body.message, "same words for accounts that do not exist");
  assert.equal(mail.sent.length, 1, "nothing is sent to an address with no account");
  mail.slowMs = 0;
});

test("a failed send is logged and audited, and the person still gets the neutral answer", async () => {
  configureMail();
  mail.sent.length = 0;
  mail.failNext = true;
  // A different account: the one used above is still inside the "one request at a time" cooldown.
  const answer = await forgot("payroll@omniworkforce.ph");
  assert.equal(answer.status, 200);
  assert.match(answer.body.message, /If an account exists/);
  assert.equal(mail.sent.length, 0);
  const logged = await waitForAudit("auth.password_reset.email_failed");
  assert.equal(logged.outcome, "failure");
  mail.failNext = false;
  removeMail();
});

// ── the Admin security panel shows the same gaps ────────────────────────────────────────────

async function overviewFor(email) {
  const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email = $1", [email]);
  const token = jwt.sign({ id: rows[0].id, email, role: rows[0].role, sv: Number(rows[0].session_version) || 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "10m" });
  const res = await fetch(`${base}/api/analytics/overview`, { headers: { Authorization: `Bearer ${token}`, "X-Forwarded-For": freshIp() } });
  assert.equal(res.status, 200);
  return (await res.json()).securityPosture.controls;
}

test("the Admin security panel flags missing mail settings and a shared authenticator key, and only Admin sees them", async () => {
  removeMail();
  delete process.env.MFA_ENCRYPTION_KEY;
  const admin = await overviewFor("admin@omniworkforce.ph");
  const mailRow = admin.find((c) => c.name === "Password-Reset Email");
  assert.equal(mailRow.level, "warn");
  assert.equal(mailRow.status, "Not set up");
  assert.equal(admin.find((c) => c.name === "Authenticator Key").level, "warn");

  configureMail();
  process.env.MFA_ENCRYPTION_KEY = "Zk8Qw3Lp6Ty1Vn9Rb4Hc7Mx2Df5Gs0Ja";
  const fixed = await overviewFor("admin@omniworkforce.ph");
  assert.equal(fixed.find((c) => c.name === "Password-Reset Email").level, "ok");
  assert.equal(fixed.find((c) => c.name === "Authenticator Key").status, "Separate key");
  const text = JSON.stringify(fixed);
  assert.equal(text.includes("Zk8Qw3Lp6Ty1Vn9Rb4Hc7Mx2Df5Gs0Ja") || text.includes("stand-in-password"), false, "no secret value is ever sent");

  const hr = await overviewFor("hr@omniworkforce.ph");
  assert.equal(hr.some((c) => /Password-Reset Email|Authenticator Key/.test(c.name)), false);
  removeMail();
  delete process.env.MFA_ENCRYPTION_KEY;
});
