/**
 * Sample emails with attached files: a new database gives every department a small example, the
 * person it was sent to can download the file, and starting the app again adds nothing.
 *
 * Same stand-in for the human check (CAPTCHA) as the other integration tests.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/demo-email-seed.test.js
 */
import test, { after, before, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
delete process.env.GEMINI_API_KEY;
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.ADMIN_INITIAL_PASSWORD;
delete process.env.STAFF_INITIAL_PASSWORD;
delete process.env.SEED_DEMO_EMAILS;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

const CAPTCHA_OK = "stand-in-captcha-token";
mock.module(new URL("../services/local-captcha.js", import.meta.url).href, {
  namedExports: {
    createCaptchaChallenge: () => ({ challengeId: "x" }),
    verifyCaptchaChallenge: () => ({ valid: false, error: "stand-in" }),
    consumeVerifiedCaptchaToken: (token) => token === CAPTCHA_OK,
  },
});

const app = (await import("../../api/index.js")).default;
const db = (await import("../config/db.js")).default;
const { DEMO_ATTACHMENT_EMAILS, demoAttachmentEmailsAreValid, seedDemoAttachmentEmails } = await import("../services/emailSeed.js");
const { ROLES } = await import("../constants/roles.js");

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.3.0.${ipCounter++}`;

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`); // forces database bootstrap
});
after(() => server?.close());

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": freshIp(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, res, body: await res.clone().json().catch(() => ({})) };
}

// Returns the sign-in token, or null when this account must finish a two-step code first (Admin
// and Payroll do on a persistent database), which a test cannot answer.
async function signIn(email, password = "test") {
  const r = await call("POST", "/api/users/login", { body: { email, password, captchaToken: CAPTCHA_OK } });
  assert.equal(r.status, 200, `${email}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.token || null;
}

test("the sample list itself is valid (real roles, files the upload rules accept)", () => {
  assert.equal(demoAttachmentEmailsAreValid(), true);
  const recipients = new Set(DEMO_ATTACHMENT_EMAILS.map((row) => row[1]));
  // Admin already has its own sample file from the first-run seed.
  assert.deepEqual([...recipients].sort(), [ROLES.EMPLOYEE, ROLES.PAYROLL, ROLES.RECRUITERS_HR, ROLES.RECRUITMENT].sort());
});

test("each department's inbox has a message with a file, and the file never travels in the list", async () => {
  const accounts = [
    ["payroll@omniworkforce.ph", "payroll-cutoff-checklist.csv"],
    ["recruitment@omniworkforce.ph", "interview-schedule.csv"],
    ["hr@omniworkforce.ph", "approved-openings.csv"],
    ["employee@omniworkforce.ph", "shift-schedule.csv"],
  ];
  for (const [email, fileName] of accounts) {
    const token = await signIn(email);
    if (!token) {
      // Two-step account: check what is stored for its department instead.
      const { rows } = await db.query(
        "SELECT attachments FROM emails WHERE recipient = $1 AND attachments @> $2::jsonb",
        [email, JSON.stringify([{ name: fileName }])]
      );
      assert.equal(rows.length, 1, `${email} should have ${fileName} waiting`);
      continue;
    }
    const inbox = await call("GET", "/api/emails?folder=inbox", { token });
    assert.equal(inbox.status, 200);
    const withFile = inbox.body.filter((mail) => Array.isArray(mail.attachments) && mail.attachments.length > 0);
    const found = withFile.find((mail) => mail.attachments.some((file) => file.name === fileName));
    assert.ok(found, `${email} should see ${fileName}`);
    assert.ok(found.attachments.every((file) => file.data === undefined), "file contents must not be in the inbox list");
  }
});

test("the person it was sent to can download the sample file", async () => {
  const token = await signIn("employee@omniworkforce.ph");
  const inbox = await call("GET", "/api/emails?folder=inbox", { token });
  const mail = inbox.body.find((m) => m.attachments?.some((file) => file.name === "shift-schedule.csv"));
  const file = mail.attachments.find((f) => f.name === "shift-schedule.csv");

  const res = await fetch(`${base}/api/emails/${mail.id}/attachments/${file.id}`, {
    headers: { Authorization: `Bearer ${token}`, "X-Forwarded-For": freshIp() },
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-disposition") || "", /^attachment;/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  const text = await res.text();
  assert.match(text, /^Day,Shift,Queue/);
});

test("another department cannot download someone else's sample file", async () => {
  const employee = await signIn("employee@omniworkforce.ph");
  const inbox = await call("GET", "/api/emails?folder=inbox", { token: employee });
  const mail = inbox.body.find((m) => m.attachments?.some((file) => file.name === "shift-schedule.csv"));
  const file = mail.attachments[0];

  const recruitment = await signIn("recruitment@omniworkforce.ph");
  const res = await fetch(`${base}/api/emails/${mail.id}/attachments/${file.id}`, {
    headers: { Authorization: `Bearer ${recruitment}`, "X-Forwarded-For": freshIp() },
  });
  assert.equal(res.status, 404);
});

test("starting the app again does not add the samples a second time", async () => {
  const before = (await db.query("SELECT count(*)::int AS n FROM emails")).rows[0].n;
  const added = await seedDemoAttachmentEmails(db, [
    "admin@omniworkforce.ph", "hr@omniworkforce.ph", "recruitment@omniworkforce.ph",
    "payroll@omniworkforce.ph", "employee@omniworkforce.ph",
  ]);
  assert.equal(added, 0);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM emails")).rows[0].n, before);
});

test("a database that was seeded before these samples existed gets them on the next start", async () => {
  const subjects = DEMO_ATTACHMENT_EMAILS.map((row) => row[2]);
  await db.query("DELETE FROM emails WHERE subject = ANY($1::text[])", [subjects]);
  const demoAccounts = [
    "admin@omniworkforce.ph", "hr@omniworkforce.ph", "recruitment@omniworkforce.ph",
    "payroll@omniworkforce.ph", "employee@omniworkforce.ph",
  ];
  assert.equal(await seedDemoAttachmentEmails(db, demoAccounts), DEMO_ATTACHMENT_EMAILS.length);
  assert.equal(await seedDemoAttachmentEmails(db, demoAccounts), 0);
  // and the original first-run sample for Admin is untouched
  const { rows } = await db.query("SELECT count(*)::int AS n FROM emails WHERE subject = 'Monthly Headcount Report & Target Updates'");
  assert.equal(rows[0].n, 1);
});

test("nothing is added when there are no demo accounts to send from", async () => {
  assert.equal(await seedDemoAttachmentEmails(db, []), 0);
  assert.equal(await seedDemoAttachmentEmails(db, ["someone.else@example.com"]), 0);
});
