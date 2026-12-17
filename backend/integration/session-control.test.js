/**
 * Who stays signed in, over HTTP.
 *
 *  - A changed role ends that person's current sign-ins, so the new role starts from a fresh sign-in (and, for a role
 *    that needs the two-step check, passes it). Saving the same role again changes nothing.
 *  - "Sign out of all devices": every token of the person who asks stops working; other people are not touched;
 *    the audit log records it.
 *  - The message for an account that cannot be deleted points to Personal data > Erase.
 *
 * Same stand-in for the human check (CAPTCHA) as the other integration tests.
 * Run: node --experimental-test-module-mocks --test backend/integration/session-control.test.js
 */
import test, { after, before, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
process.env.NODE_ENV = "test";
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
const PERSON = "session.control.person@omniworkforce.ph";

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.8.0.${ipCounter++}`;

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
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function signIn(email, password) {
  const r = await call("POST", "/api/users/login", { body: { email, password, captchaToken: CAPTCHA_OK } });
  assert.equal(r.status, 200, `${email}: ${JSON.stringify(r.body)}`);
  assert.ok(r.body.token, `${email} got no token: ${JSON.stringify(r.body)}`);
  return r.body.token;
}
// The Admin session is minted directly: other test files in a shared real-database run may have switched
// two-step sign-in on for this account, and what is under test here is the effect on someone else's session.
async function mint(email) {
  const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email = $1", [email]);
  const row = rows[0];
  return jwt.sign({ id: row.id, email: row.email, role: row.role, sv: Number(row.session_version) || 0 }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: "10m",
  });
}
const idOf = async (email) => String((await db.query("SELECT id FROM users WHERE email = $1", [email])).rows[0].id);

let adminToken;
let personId;

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
  adminToken = await mint("admin@omniworkforce.ph");
  const made = await call("POST", "/api/users", { token: adminToken, body: { email: PERSON, role: ROLES.EMPLOYEE, password: PASSWORD } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  personId = await idOf(PERSON);
});

after(async () => {
  server?.close();
  try {
    await db.query("DELETE FROM users WHERE email = $1", [PERSON]);
  } catch (err) {
    console.warn("cleanup skipped:", err.message);
  }
});

test("a changed role ends the person's current sign-ins; the same role again does not", async () => {
  const before = await signIn(PERSON, PASSWORD);
  assert.equal((await call("GET", "/api/users/me", { token: before })).status, 200);

  const same = await call("PATCH", `/api/users/${personId}`, { token: adminToken, body: { role: ROLES.EMPLOYEE } });
  assert.equal(same.status, 200, JSON.stringify(same.body));
  assert.equal((await call("GET", "/api/users/me", { token: before })).status, 200, "saving the same role keeps the sign-in");

  const changed = await call("PATCH", `/api/users/${personId}`, { token: adminToken, body: { role: ROLES.RECRUITMENT } });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  const ended = await call("GET", "/api/users/me", { token: before });
  assert.equal(ended.status, 401);
  assert.equal(ended.body.code, "SESSION_ENDED");

  const again = await signIn(PERSON, PASSWORD);
  const me = await call("GET", "/api/users/me", { token: again });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.role, ROLES.RECRUITMENT, "the new sign-in carries the new role");
});

test("sign out of all devices ends every token of that person, and nobody else's", async () => {
  const phone = await signIn(PERSON, PASSWORD);
  const laptop = await signIn(PERSON, PASSWORD);
  const colleague = await signIn("hr@omniworkforce.ph", "test");
  for (const token of [phone, laptop, colleague]) assert.equal((await call("GET", "/api/users/me", { token })).status, 200);

  const ended = await call("POST", "/api/users/me/sign-out-everywhere", { token: phone });
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  for (const token of [phone, laptop]) {
    const r = await call("GET", "/api/users/me", { token });
    assert.equal(r.status, 401);
    assert.equal(r.body.code, "SESSION_ENDED");
  }
  assert.equal((await call("GET", "/api/users/me", { token: colleague })).status, 200, "another person stays signed in");
  assert.equal((await call("POST", "/api/users/me/sign-out-everywhere", {})).status, 401, "needs a sign-in");

  const { rows } = await db.query("SELECT actor_id FROM audit_logs WHERE action = 'auth.sessions.end_all' ORDER BY id DESC LIMIT 1");
  assert.equal(String(rows[0]?.actor_id), personId, "the audit log names who did it");

  const fresh = await signIn(PERSON, PASSWORD);
  assert.equal((await call("GET", "/api/users/me", { token: fresh })).status, 200, "a new sign-in works");
});

test("an account with history cannot be deleted, and the message points to Erase", async () => {
  await db.query("INSERT INTO notifications (user_id, title, description) VALUES ($1, 'SESSION-TEST', 'history')", [personId]);
  try {
    const refused = await call("DELETE", `/api/users/${personId}`, { token: adminToken });
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.match(refused.body.error, /already has records/i);
    assert.match(refused.body.error, /Personal data > Erase/);
  } finally {
    await db.query("DELETE FROM notifications WHERE title = 'SESSION-TEST'");
  }
});
