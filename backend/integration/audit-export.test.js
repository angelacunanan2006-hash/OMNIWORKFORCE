/**
 * Audit-log export (CSV), over HTTP.
 *
 *  - Only the Admin Office can download it; no sign-in is refused, other roles are refused.
 *  - A real CSV: header row, quoted cells, a spreadsheet-formula guard, date and outcome filters, bad dates refused.
 *  - The download itself is written to the audit trail.
 *
 * Same stand-in for the human check (CAPTCHA) as the other integration tests.
 * Run: node --experimental-test-module-mocks --test backend/integration/audit-export.test.js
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
const { csvCell, AUDIT_EXPORT_MAX_ROWS } = await import("../services/audit.js");

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.9.0.${ipCounter++}`;

async function raw(path, { token } = {}) {
  const res = await fetch(`${base}${path}`, {
    headers: { "X-Forwarded-For": freshIp(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  return { status: res.status, headers: res.headers, text: await res.text() };
}
async function signIn(email, password) {
  const res = await fetch(`${base}/api/users/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": freshIp() },
    body: JSON.stringify({ email, password, captchaToken: CAPTCHA_OK }),
  });
  const body = await res.json();
  assert.ok(body.token, `${email} got no token: ${JSON.stringify(body)}`);
  return body.token;
}
// The Admin session is minted directly: other test files in a shared real-database run may have switched two-step
// sign-in on for this account, and what is under test here is the export, not the sign-in.
async function mintAdmin() {
  const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email = 'admin@omniworkforce.ph'");
  const row = rows[0];
  return jwt.sign({ id: row.id, email: row.email, role: row.role, sv: Number(row.session_version) || 0 }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: "10m",
  });
}

let adminToken;

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
  adminToken = await mintAdmin();
  await db.query(
    `INSERT INTO audit_logs (actor_email, actor_role, action, outcome, ip, details)
     VALUES ($1, 'Employee', 'test.export_guard', 'failure', '+1.2.3.4', $2::jsonb)`,
    ['=HYPERLINK("http://example.invalid","x")', JSON.stringify({ note: 'a, "quoted" value' })]
  );
});

after(() => {
  server?.close();
});

test("only the Admin Office can download the audit log", async () => {
  assert.equal((await raw("/api/audit-logs/export")).status, 401);
  const hr = await signIn("hr@omniworkforce.ph", "test");
  assert.equal((await raw("/api/audit-logs/export", { token: hr })).status, 403);
  const ok = await raw("/api/audit-logs/export", { token: adminToken });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("content-type"), /^text\/csv/);
  assert.match(ok.headers.get("content-disposition"), /^attachment; filename="audit-log-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  // (text() drops the byte-order mark that lets Excel read accents correctly, so check the raw bytes for it.)
  assert.ok(ok.text.startsWith("id,time_utc,actor_id,actor_email,actor_role,action,entity_type,entity_id,outcome,ip,details\r\n"));
  const bytes = new Uint8Array(await (await fetch(`${base}/api/audit-logs/export`, { headers: { Authorization: `Bearer ${adminToken}`, "X-Forwarded-For": freshIp() } })).arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.ok(Number(ok.headers.get("x-export-rows")) >= 1);
});

test("cells are quoted properly and nothing can run as a spreadsheet formula", async () => {
  const res = await raw("/api/audit-logs/export?action=test.export_guard", { token: adminToken });
  assert.equal(res.status, 200);
  const line = res.text.split("\r\n")[1];
  assert.ok(line.includes(`"'=HYPERLINK(""http://example.invalid"",""x"")"`), `unexpected line: ${line}`);
  assert.ok(line.includes("'+1.2.3.4"), "an address that starts with + is guarded");
  assert.ok(line.includes(`"{""note"":""a, \\""quoted\\"" value""}"`), `details cell: ${line}`);
  // No cell starts with a formula character (after the quote that wraps it).
  for (const cell of line.match(/"(?:[^"]|"")*"|[^,]*/g) || []) {
    const inner = cell.startsWith('"') ? cell.slice(1) : cell;
    assert.ok(!/^[=+\-@]/.test(inner), `cell starts like a formula: ${cell}`);
  }
});

test("the csvCell rules", () => {
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(undefined), "");
  assert.equal(csvCell(42), "42");
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("two\nlines"), '"two\nlines"');
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("-2+3"), "'-2+3");
  assert.equal(csvCell("\tcmd"), "'\tcmd");
  assert.equal(csvCell({ a: 1 }), '"{""a"":1}"');
  assert.ok(AUDIT_EXPORT_MAX_ROWS >= 1000);
});

test("date and outcome filters work and bad ones are refused", async () => {
  const future = await raw("/api/audit-logs/export?from=2999-01-01", { token: adminToken });
  assert.equal(future.status, 200);
  assert.equal(future.headers.get("x-export-rows"), "0");
  assert.equal(future.text.split("\r\n").filter(Boolean).length, 1, "only the header row");

  const past = await raw("/api/audit-logs/export?to=2000-01-01", { token: adminToken });
  assert.equal(past.headers.get("x-export-rows"), "0");

  const failures = await raw("/api/audit-logs/export?outcome=failure&action=test.export_guard", { token: adminToken });
  assert.equal(failures.headers.get("x-export-rows"), "1");
  const successOnly = await raw("/api/audit-logs/export?outcome=success&action=test.export_guard", { token: adminToken });
  assert.equal(successOnly.headers.get("x-export-rows"), "0");

  for (const bad of ["from=yesterday", "to=2026-13-40", "from=2026-02-30", "from=2026-12-02&to=2026-12-01", "outcome=maybe"]) {
    const r = await raw(`/api/audit-logs/export?${bad}`, { token: adminToken });
    assert.equal(r.status, 400, bad);
    assert.ok(!/at .*\.js|Error:/.test(r.text), "no internals in the message");
  }
});

test("the download is written to the audit trail", async () => {
  await raw("/api/audit-logs/export?from=2000-01-01&to=2999-12-31&outcome=failure", { token: adminToken });
  const { rows } = await db.query("SELECT actor_email, actor_role, outcome, details FROM audit_logs WHERE action = 'audit.export' ORDER BY id DESC LIMIT 1");
  assert.equal(rows[0].actor_email, "admin@omniworkforce.ph");
  assert.equal(rows[0].outcome, "success");
  assert.equal(rows[0].details.from, "2000-01-01");
  assert.equal(rows[0].details.outcome, "failure");
  assert.ok(Number.isInteger(rows[0].details.rows));
  assert.equal(rows[0].details.truncated, false);
});
