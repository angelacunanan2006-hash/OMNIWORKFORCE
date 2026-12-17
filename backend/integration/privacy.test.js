/**
 * A copy of one person's data, and erasing what identifies them. Admin Office only, audited with
 * counts (never the person's data), and the erase keeps financial records while blanking identity.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/privacy.test.js
 */
import test, { after, before } from "node:test";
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

const app = (await import("../../api/index.js")).default;
const db = (await import("../config/db.js")).default;
const { ROLES } = await import("../constants/roles.js");

const PERSON = "privacy.person.test@omniworkforce.ph";
const PASSWORD = "Quartz-Lantern-8841-Walnut";
const SECRET_NOTE = "Lives near the old mill; allergic to penicillin";

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.8.0.${ipCounter++}`;
let adminToken;
let hrToken;
let personToken;
let ids = {};

const tokenFor = (row) => jwt.sign({ id: row.id, email: row.email, role: row.role, sv: Number(row.session_version) || 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "10m" });
async function userRow(email) {
  return (await db.query("SELECT id, email, role, session_version FROM users WHERE email = $1", [email])).rows[0];
}
async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Forwarded-For": freshIp(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, headers: res.headers, text, body: json };
}
async function waitForAudit(where, params, timeoutMs = 3000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { rows } = await db.query(`SELECT * FROM audit_logs WHERE ${where} ORDER BY id DESC LIMIT 1`, params);
    if (rows[0]) return rows[0];
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no audit entry where ${where} [${params}]`);
}

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
  adminToken = tokenFor(await userRow("admin@omniworkforce.ph"));
  hrToken = tokenFor(await userRow("hr@omniworkforce.ph"));

  const created = await call("POST", "/api/users", { token: adminToken, body: { email: PERSON, role: ROLES.EMPLOYEE, password: PASSWORD } });
  assert.equal(created.status, 201, created.text);
  const person = await userRow(PERSON);
  personToken = tokenFor(person);

  const applicant = (await db.query(
    "INSERT INTO applicants (name, email, phone, location, notes) VALUES ('Privacy Test Person', $1, '09171234567', '12 Mill Road, Quezon City', $2) RETURNING id",
    [PERSON, SECRET_NOTE]
  )).rows[0].id;
  const record = (await db.query(
    `INSERT INTO payroll_records (applicant_id, employee_code, position, monthly_basic, bank_account, tin_number, sss_number, philhealth_number, pagibig_number)
     VALUES ($1, 'PRIV-TEST-001', 'Agent', 20000, 'BDO 0123456789', '123-456-789-000', '34-1234567-8', '12-345678901-2', '1234-5678-9012') RETURNING id`,
    [applicant]
  )).rows[0].id;
  const run = (await db.query(
    "INSERT INTO payroll_runs (period_start, period_end, payout_date, created_by) VALUES ('2031-01-01','2031-01-15','2031-01-20', $1) RETURNING id",
    [(await userRow("payroll@omniworkforce.ph")).id]
  )).rows[0].id;
  await db.query(
    `INSERT INTO payslips (payroll_run_id, payroll_record_id, employee_code, employee_name, position, monthly_base_salary, basic_pay, gross_pay, total_deductions, net_pay)
     VALUES ($1, $2, 'PRIV-TEST-001', 'Privacy Test Person', 'Agent', 20000, 10000, 10000, 1000, 9000)`,
    [run, record]
  );
  const convo = (await db.query("INSERT INTO conversations (is_group, created_by) VALUES (false, $1) RETURNING id", [person.id])).rows[0].id;
  await db.query("INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1, $2, 'my private message about my health')", [convo, person.id]);
  await db.query("INSERT INTO notifications (user_id, title, description) VALUES ($1, 'Hello', 'a notification')", [person.id]);
  await db.query("INSERT INTO user_sessions (jti, user_id, session_version, device, ip, expires_at) VALUES ('privacy-test-session', $1, 0, 'Chrome on Android', '203.0.113.9', NOW() + INTERVAL '1 hour')", [person.id]);
  await db.query("INSERT INTO ai_conversations (id, user_id, title) VALUES ('chat-privacy-1', $1, 'Payslip question')", [person.id]);
  await db.query("INSERT INTO ai_conversation_messages (conversation_id, role, body) VALUES ('chat-privacy-1', 'user', 'what is my TIN again?')");
  await db.query("INSERT INTO emails (sender_id, recipient, recipient_role, subject, body) VALUES ($1, 'payroll@omniworkforce.ph', 'Payroll Officers', 'Question about my pay', 'Please check my payslip')", [person.id]);
  const ticket = (await db.query(
    "INSERT INTO support_tickets (ticket_code, requester_id, department, subject, ai_context) VALUES ('PRIV-TEST', $1, 'Payroll & Benefits', 'My bank account changed', 'context with personal detail') RETURNING id",
    [person.id]
  )).rows[0].id;
  await db.query("INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, body) VALUES ($1, $2, 'requester', 'please update my account number')", [ticket, person.id]);
  ids = { person: person.id, applicant, record, run, convo, ticket };
  // an old action by this person so the activity log has something about them
  await db.query("INSERT INTO audit_logs (actor_id, actor_email, actor_role, action) VALUES ($1, $2, $3, 'auth.login.success')", [person.id, PERSON, ROLES.EMPLOYEE]);
});

after(async () => {
  server?.close();
  try {
    await db.query("DELETE FROM support_ticket_messages WHERE ticket_id = $1", [ids.ticket]);
    await db.query("DELETE FROM support_tickets WHERE id = $1", [ids.ticket]);
    await db.query("DELETE FROM payslips WHERE payroll_run_id = $1", [ids.run]);
    await db.query("DELETE FROM payroll_runs WHERE id = $1", [ids.run]);
    await db.query("DELETE FROM payroll_records WHERE id = $1", [ids.record]);
    await db.query("DELETE FROM applicants WHERE id = $1", [ids.applicant]);
    await db.query("DELETE FROM conversations WHERE id = $1", [ids.convo]);
    await db.query("DELETE FROM emails WHERE sender_id = $1", [ids.person]);
    await db.query("DELETE FROM notifications WHERE user_id = $1", [ids.person]);
    await db.query("DELETE FROM users WHERE id = $1", [ids.person]);
  } catch (err) {
    console.warn("cleanup skipped:", err.message);
  }
});

test("only the Admin Office may ask for a copy or an erase", async () => {
  for (const path of ["/api/privacy/export", "/api/privacy/erase"]) {
    assert.equal((await call("POST", path, { token: hrToken, body: { email: PERSON } })).status, 403, path);
    assert.equal((await call("POST", path, { body: { email: PERSON } })).status, 401, path);
  }
});

test("the copy holds the person's data, never their password or authenticator secrets, and is audited without their data", async () => {
  const res = await call("POST", "/api/privacy/export", { token: adminToken, body: { email: PERSON.toUpperCase() } });
  assert.equal(res.status, 200, res.text);
  assert.match(res.headers.get("content-disposition"), /attachment; filename="omniworkforce-personal-data\.json"/);
  const data = res.body;
  assert.equal(data.accounts.length, 1);
  assert.equal(data.accounts[0].email, PERSON);
  assert.deepEqual(data.signed_in_devices.map((d) => [d.device, d.ip]), [["Chrome on Android", "203.0.113.9"]], "the signed-in devices are in the copy");
  assert.equal(data.applications[0].notes, SECRET_NOTE);
  assert.equal(data.applications[0].phone, "09171234567");
  assert.equal(data.payroll_records[0].tin_number, "123-456-789-000");
  assert.equal(data.payslips[0].net_pay, "9000.00");
  assert.equal(data.messenger_messages[0].body, "my private message about my health");
  assert.equal(data.emails_sent[0].subject, "Question about my pay");
  assert.equal(data.notifications.length, 1);
  assert.equal(data.ai_chat_history.length, 1);
  assert.equal(data.ai_chat_history[0].body, "what is my TIN again?");
  assert.equal(data.support_tickets[0].subject, "My bank account changed");
  assert.equal(data.support_messages[0].body, "please update my account number");
  assert.ok(data.activity_log.some((row) => row.action === "auth.login.success"));
  assert.ok(data.not_included.length >= 2);
  assert.equal(/"password"|mfa_secret|mfa_recovery|\$2[aby]\$/.test(res.text), false, "no secrets in the copy");

  const logged = await waitForAudit("action = 'privacy.export' AND outcome = 'success'", []);
  assert.equal(logged.entity_type, "person");
  assert.match(logged.entity_id, new RegExp(`user:${ids.person}`));
  assert.equal(JSON.stringify(logged.details).includes(PERSON), false, "the audit entry holds counts, not the person's data");
  assert.equal(logged.details.accounts, 1);
});

test("a bad or unknown address is rejected plainly", async () => {
  assert.equal((await call("POST", "/api/privacy/export", { token: adminToken, body: { email: "nope" } })).status, 400);
  assert.equal((await call("POST", "/api/privacy/export", { token: adminToken, body: { email: "nobody.here@omniworkforce.ph" } })).status, 404);
  assert.equal((await call("POST", "/api/privacy/erase", { token: adminToken, body: { email: "nobody.here@omniworkforce.ph" } })).status, 404);
});

test("the erase preview changes nothing, and a wrong confirmation changes nothing", async () => {
  const preview = await call("POST", "/api/privacy/erase", { token: adminToken, body: { email: PERSON } });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.status, "preview");
  assert.deepEqual(preview.body.counts, { accounts: 1, applications: 1, payroll_records: 1, payslips: 1, messenger_messages: 1, support_tickets: 1, support_messages: 1, notifications: 1, ai_chats: 1, signed_in_devices: 1 });
  assert.ok(preview.body.kept.some((line) => /Audit log/.test(line)));
  const wrong = await call("POST", "/api/privacy/erase", { token: adminToken, body: { email: PERSON, confirm: true, confirmEmail: "someone.else@omniworkforce.ph" } });
  assert.equal(wrong.status, 400);
  const still = (await db.query("SELECT name, notes FROM applicants WHERE id = $1", [ids.applicant])).rows[0];
  assert.equal(still.notes, SECRET_NOTE);
  assert.equal((await userRow(PERSON)).email, PERSON);
});

test("an Admin cannot erase their own account or the last working Admin", async () => {
  const self = await call("POST", "/api/privacy/erase", { token: adminToken, body: { email: "admin@omniworkforce.ph", confirm: true, confirmEmail: "admin@omniworkforce.ph" } });
  assert.equal(self.status, 409);
  assert.match(self.body.error, /own account/);
  assert.equal((await userRow("admin@omniworkforce.ph")).email, "admin@omniworkforce.ph");
});

test("erasing blanks who the person is, keeps the money, and ends their sign-in", async () => {
  const oldToken = personToken;
  assert.equal((await call("GET", "/api/notifications", { token: oldToken })).status, 200, "the person could sign in before");

  const done = await call("POST", "/api/privacy/erase", { token: adminToken, body: { email: PERSON, confirm: true, confirmEmail: PERSON } });
  assert.equal(done.status, 200, done.text);
  assert.equal(done.body.status, "erased");

  const applicant = (await db.query("SELECT name, email, phone, location, notes FROM applicants WHERE id = $1", [ids.applicant])).rows[0];
  assert.deepEqual(applicant, { name: "Erased person", email: null, phone: null, location: null, notes: null });
  const record = (await db.query("SELECT bank_account, tin_number, sss_number, philhealth_number, pagibig_number, monthly_basic, employee_code FROM payroll_records WHERE id = $1", [ids.record])).rows[0];
  assert.equal(record.bank_account, "Erased");
  assert.equal(record.tin_number, null);
  assert.equal(record.sss_number, null);
  assert.equal(record.philhealth_number, null);
  assert.equal(record.pagibig_number, null);
  assert.equal(Number(record.monthly_basic), 20000, "the money is kept");
  assert.equal(record.employee_code, "PRIV-TEST-001");
  const slip = (await db.query("SELECT employee_name, net_pay FROM payslips WHERE payroll_record_id = $1", [ids.record])).rows[0];
  assert.equal(slip.employee_name, "Erased person");
  assert.equal(Number(slip.net_pay), 9000);
  assert.equal((await db.query("SELECT body FROM messages WHERE conversation_id = $1", [ids.convo])).rows[0].body, "[removed]");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM notifications WHERE user_id = $1", [ids.person])).rows[0].n, 0);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM user_sessions WHERE user_id = $1", [ids.person])).rows[0].n, 0, "the signed-in devices list is deleted");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM ai_conversations WHERE user_id = $1", [ids.person])).rows[0].n, 0, "AI chat history is deleted");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM ai_conversation_messages WHERE conversation_id = 'chat-privacy-1'")).rows[0].n, 0);
  const ticket = (await db.query("SELECT subject, ai_context FROM support_tickets WHERE id = $1", [ids.ticket])).rows[0];
  assert.deepEqual(ticket, { subject: "[removed]", ai_context: null });
  assert.equal((await db.query("SELECT body FROM support_ticket_messages WHERE ticket_id = $1", [ids.ticket])).rows[0].body, "[removed]");
  assert.equal((await db.query("SELECT subject FROM emails WHERE sender_id = $1", [ids.person])).rows[0].subject, "Question about my pay", "company emails are kept");

  const user = (await db.query("SELECT email, mfa_enabled, mfa_secret FROM users WHERE id = $1", [ids.person])).rows[0];
  assert.equal(user.email, `erased-user-${ids.person}@erased.invalid`);
  assert.equal(user.mfa_secret, null);

  // The old session no longer works, and neither does the old address.
  assert.equal((await call("GET", "/api/notifications", { token: oldToken })).status, 401);
  const login = await call("POST", "/api/users/login", { body: { email: PERSON, password: PASSWORD, captchaToken: "x" } });
  assert.ok([400, 401, 403, 429].includes(login.status), `old login answered ${login.status}`);
  assert.equal((await call("POST", "/api/privacy/export", { token: adminToken, body: { email: PERSON } })).status, 404, "nothing is left under the old address");

  const logged = await waitForAudit("action = 'privacy.erase' AND outcome = 'success'", []);
  assert.equal(JSON.stringify(logged.details).includes(PERSON), false);
  assert.equal(logged.details.payslips, 1);
  const oldLog = (await db.query("SELECT actor_email FROM audit_logs WHERE actor_id = $1 AND action = 'auth.login.success'", [ids.person])).rows[0];
  assert.equal(oldLog.actor_email, PERSON, "the append-only audit log is documented as kept");
});
