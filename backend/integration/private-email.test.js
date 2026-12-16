/**
 * Who can see an email, and who is told about it, over HTTP.
 *
 *  - A DEPARTMENT email (no person chosen): everyone in the receiving department sees it and is notified;
 *    other departments do not. Admin Office keeps its oversight of department mail.
 *  - A PRIVATE email (one person chosen, which is what a reply does): only the sender and that person see it,
 *    open its files, mark it read or delete it, and only that person is notified. A colleague with the same job,
 *    another department and Admin Office all get nothing.
 *
 * Same stand-in for the human check (CAPTCHA) as the other integration tests.
 * Run: node --experimental-test-module-mocks --test backend/integration/private-email.test.js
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
const { ROLES } = await import("../constants/roles.js");

const PASSWORD = "Quartz-Lantern-8841-Walnut";
const EMPLOYEE_2 = "private.email.employee2@omniworkforce.ph";
const HR_2 = "private.email.hr2@omniworkforce.ph";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.6.0.${ipCounter++}`;
const tokens = {};
const ids = {};

async function raw(method, path, { token, body } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": freshIp(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function call(method, path, options) {
  const res = await raw(method, path, options);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function signIn(email, password = "test") {
  const r = await call("POST", "/api/users/login", { body: { email, password, captchaToken: CAPTCHA_OK } });
  assert.equal(r.status, 200, `${email}: ${JSON.stringify(r.body)}`);
  if (r.body.mfaRequired) {
    // Another test file in the same real-database run may have switched two-step sign-in on for this
    // account; the question here is who can see which email, so mint the session the server would give.
    const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email = $1", [email]);
    const row = rows[0];
    return jwt.sign(
      { id: row.id, email: row.email, role: row.role, sv: Number(row.session_version) || 0 },
      process.env.JWT_SECRET,
      { algorithm: "HS256", expiresIn: "10m" }
    );
  }
  assert.ok(r.body.token, `${email} got no token: ${JSON.stringify(r.body)}`);
  return r.body.token;
}
async function userId(email) {
  const { rows } = await db.query("SELECT id FROM users WHERE email = $1", [email]);
  return String(rows[0].id);
}

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`); // forces database bootstrap
  tokens.admin = await signIn("admin@omniworkforce.ph");
  for (const [email, role] of [
    [EMPLOYEE_2, ROLES.EMPLOYEE],
    [HR_2, ROLES.RECRUITERS_HR],
  ]) {
    const made = await call("POST", "/api/users", { token: tokens.admin, body: { email, role, password: PASSWORD } });
    assert.equal(made.status, 201, JSON.stringify(made.body));
  }
  tokens.employee = await signIn("employee@omniworkforce.ph");
  tokens.employee2 = await signIn(EMPLOYEE_2, PASSWORD);
  tokens.hr = await signIn("hr@omniworkforce.ph");
  tokens.hr2 = await signIn(HR_2, PASSWORD);
  tokens.payroll = await signIn("payroll@omniworkforce.ph");
  for (const [name, email] of [
    ["admin", "admin@omniworkforce.ph"],
    ["employee", "employee@omniworkforce.ph"],
    ["employee2", EMPLOYEE_2],
    ["hr", "hr@omniworkforce.ph"],
    ["hr2", HR_2],
    ["payroll", "payroll@omniworkforce.ph"],
  ]) {
    ids[name] = await userId(email);
  }
});

after(async () => {
  server?.close();
  try {
    const mine = [ids.employee2, ids.hr2];
    await db.query("DELETE FROM emails WHERE subject LIKE 'PRIVATE-TEST %'");
    await db.query("DELETE FROM notifications WHERE description LIKE 'PRIVATE-TEST %'");
    await db.query("DELETE FROM users WHERE id = ANY($1::bigint[])", [mine]);
  } catch (err) {
    console.warn("cleanup skipped:", err.message);
  }
});

const inboxOf = async (who) => (await call("GET", "/api/emails?folder=inbox", { token: tokens[who] })).body;
const subjectsOf = (rows) => rows.map((row) => row.subject);
const newEmailNotes = async (who, subject) =>
  (await call("GET", "/api/notifications", { token: tokens[who] })).body.filter(
    (n) => n.title === "New email" && n.description === subject
  );

test("a department email reaches everyone in that department, and nobody in the other departments", async () => {
  const subject = "PRIVATE-TEST department question";
  const sent = await call("POST", "/api/emails", {
    token: tokens.employee,
    body: { recipient: "hr@omniworkforce.ph", recipient_role: ROLES.RECRUITERS_HR, subject, body: "Hello HR team" },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));

  assert.ok(subjectsOf(await inboxOf("hr")).includes(subject), "HR sees it");
  assert.ok(subjectsOf(await inboxOf("hr2")).includes(subject), "the other HR person sees it too");
  assert.equal((await newEmailNotes("hr", subject)).length, 1);
  assert.equal((await newEmailNotes("hr2", subject)).length, 1);

  assert.ok(!subjectsOf(await inboxOf("payroll")).includes(subject), "another department does not");
  assert.ok(!subjectsOf(await inboxOf("employee2")).includes(subject), "a colleague of the sender does not");
  assert.equal((await newEmailNotes("payroll", subject)).length, 0);
  assert.equal((await newEmailNotes("employee2", subject)).length, 0);
  // Admin Office keeps its oversight of department mail.
  assert.ok(subjectsOf(await inboxOf("admin")).includes(subject), "Admin Office can see department mail");
});

test("a reply to one person is seen, opened and notified only for that person", async () => {
  const subject = "PRIVATE-TEST private reply";
  const sent = await call("POST", "/api/emails", {
    token: tokens.hr,
    body: {
      recipient_role: ROLES.EMPLOYEE,
      recipient_user_id: ids.employee,
      subject,
      body: "Your leave request is approved.",
      attachments: [{ name: "Approval.pdf", data: PDF.toString("base64") }],
    },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const email = sent.body;
  assert.equal(String(email.recipient_id), ids.employee);
  assert.equal(email.recipient, "employee@omniworkforce.ph", "the address comes from the person, not the browser");

  // The person it is for
  const mine = (await inboxOf("employee")).find((row) => row.subject === subject);
  assert.ok(mine, "the person sees it");
  assert.equal(mine.sender_email, "hr@omniworkforce.ph");
  assert.equal(mine.sender_role, ROLES.RECRUITERS_HR, "the sender's department is there, so a reply can go back to them");
  assert.equal((await newEmailNotes("employee", subject)).length, 1);
  const file = await raw("GET", `/api/emails/${email.id}/attachments/${mine.attachments[0].id}`, { token: tokens.employee });
  assert.equal(file.status, 200);

  // The sender
  assert.ok(subjectsOf((await call("GET", "/api/emails?folder=sent", { token: tokens.hr })).body).includes(subject));

  // Everybody else: a colleague with the same job, the sender's own department, another department, Admin Office
  for (const other of ["employee2", "hr2", "payroll", "admin"]) {
    assert.ok(!subjectsOf(await inboxOf(other)).includes(subject), `${other} must not see it in the inbox`);
    assert.ok(!subjectsOf((await call("GET", "/api/emails?folder=sent", { token: tokens[other] })).body).includes(subject));
    assert.equal((await newEmailNotes(other, subject)).length, 0, `${other} must not be notified`);
    const peek = await raw("GET", `/api/emails/${email.id}/attachments/${mine.attachments[0].id}`, { token: tokens[other] });
    assert.equal(peek.status, 404, `${other} must not open its file`);
    const read = await call("PATCH", `/api/emails/${email.id}/read`, { token: tokens[other] });
    assert.equal(read.status, 404, `${other} must not mark it read`);
    const del = await raw("DELETE", `/api/emails/${email.id}`, { token: tokens[other] });
    assert.equal(del.status, 404, `${other} must not delete it`);
  }
  const still = await db.query("SELECT is_read FROM emails WHERE id = $1", [email.id]);
  assert.equal(still.rows.length, 1, "nobody else could delete it");
  assert.equal(still.rows[0].is_read, false, "nobody else could mark it read");

  // The person it is for can mark it read, and either of the two can delete it
  assert.equal((await call("PATCH", `/api/emails/${email.id}/read`, { token: tokens.employee })).status, 200);
  assert.equal((await raw("DELETE", `/api/emails/${email.id}`, { token: tokens.hr })).status, 204);
});

test("Admin Office sees its own private mail, but never other people's", async () => {
  const toAdmin = "PRIVATE-TEST to the admin";
  const sent = await call("POST", "/api/emails", {
    token: tokens.payroll,
    body: { recipient_role: ROLES.ADMIN, recipient_user_id: ids.admin, subject: toAdmin, body: "Private note for you" },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.ok(subjectsOf(await inboxOf("admin")).includes(toAdmin));
  assert.equal((await newEmailNotes("admin", toAdmin)).length, 1);
  assert.ok(!subjectsOf(await inboxOf("hr")).includes(toAdmin));

  const betweenOthers = "PRIVATE-TEST between two others";
  const other = await call("POST", "/api/emails", {
    token: tokens.employee,
    body: { recipient_role: ROLES.RECRUITERS_HR, recipient_user_id: ids.hr, subject: betweenOthers, body: "Just for you" },
  });
  assert.equal(other.status, 201, JSON.stringify(other.body));
  assert.ok(subjectsOf(await inboxOf("hr")).includes(betweenOthers));
  assert.ok(!subjectsOf(await inboxOf("admin")).includes(betweenOthers), "Admin Office does not see it");
  assert.equal((await raw("DELETE", `/api/emails/${other.body.id}`, { token: tokens.admin })).status, 404);
});

test("a private message needs a real person in the chosen department", async () => {
  const base = { recipient_role: ROLES.RECRUITERS_HR, subject: "PRIVATE-TEST bad target", body: "x" };
  const wrongDepartment = await call("POST", "/api/emails", { token: tokens.employee, body: { ...base, recipient_user_id: ids.payroll } });
  assert.equal(wrongDepartment.status, 400);
  assert.match(wrongDepartment.body.error, /not in the chosen department/i);
  const missing = await call("POST", "/api/emails", { token: tokens.employee, body: { ...base, recipient_user_id: "999999999" } });
  assert.equal(missing.status, 404);
  for (const bad of ["abc", "1; DROP TABLE emails", "-5", "99999999999999999999", {}, []]) {
    const r = await call("POST", "/api/emails", { token: tokens.employee, body: { ...base, recipient_user_id: bad } });
    assert.equal(r.status, 400, `recipient_user_id ${JSON.stringify(bad)} must be refused with 400, got ${r.status}`);
  }
  const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM emails WHERE subject = 'PRIVATE-TEST bad target'");
  assert.equal(rows[0].n, 0, "nothing was saved");
});

test("deleting a person removes their private mail instead of turning it into department mail", async () => {
  const subject = "PRIVATE-TEST goes with the person";
  const made = await call("POST", "/api/users", {
    token: tokens.admin,
    body: { email: "private.email.leaver@omniworkforce.ph", role: ROLES.EMPLOYEE, password: PASSWORD },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const leaverId = await userId("private.email.leaver@omniworkforce.ph");
  const sent = await call("POST", "/api/emails", {
    token: tokens.hr,
    body: { recipient_role: ROLES.EMPLOYEE, recipient_user_id: leaverId, subject, body: "Goodbye" },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  // The API refuses to delete an account that already has history, and says why in plain words.
  const refused = await call("DELETE", `/api/users/${leaverId}`, { token: tokens.admin });
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.match(refused.body.error, /already has records/i);
  // With its notifications gone the account can go, and the private mail goes with it.
  await db.query("DELETE FROM notifications WHERE user_id = $1", [leaverId]);
  const removed = await call("DELETE", `/api/users/${leaverId}`, { token: tokens.admin });
  assert.equal(removed.status, 204);
  assert.ok(!subjectsOf(await inboxOf("employee")).includes(subject), "it did not become department mail");
  const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM emails WHERE subject = $1", [subject]);
  assert.equal(rows[0].n, 0);
});
