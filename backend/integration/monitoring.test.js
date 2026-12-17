/**
 * What an operator can see when something goes wrong:
 *  - every response carries a request id, and a 500 gives the person that id to quote;
 *  - the matching log line is one JSON object with the facts and none of the personal data;
 *  - /api/ready says whether the database answers and which schema step it is on;
 *  - the schema ledger records the named upgrade steps, and notices a database newer than the code.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/monitoring.test.js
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
const { applySchema } = await import("../config/initDb.js");
const { SCHEMA_STEPS, EXPECTED_SCHEMA_VERSION, checkSchemaVersion } = await import("../config/schemaVersion.js");

let server;
let base;
let token;
let ipCounter = 10;
const freshIp = () => `10.7.0.${ipCounter++}`;

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
  const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email = 'admin@omniworkforce.ph'");
  token = jwt.sign({ id: rows[0].id, email: rows[0].email, role: rows[0].role, sv: Number(rows[0].session_version) || 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "10m" });
});
after(async () => {
  server?.close();
  await db.query("DELETE FROM schema_migrations WHERE version > $1", [EXPECTED_SCHEMA_VERSION]).catch(() => {});
});

const api = (path, headers = {}) => fetch(`${base}${path}`, { headers: { "X-Forwarded-For": freshIp(), ...headers } });

test("every response carries a request id; a sensible one sent by the caller is kept", async () => {
  const plain = await api("/api/health");
  assert.match(plain.headers.get("x-request-id"), /^[0-9a-f-]{36}$/);
  const kept = await api("/api/health", { "X-Request-Id": "trace-abc-123456" });
  assert.equal(kept.headers.get("x-request-id"), "trace-abc-123456");
  const replaced = await api("/api/health", { "X-Request-Id": "bad id with spaces" });
  assert.notEqual(replaced.headers.get("x-request-id"), "bad id with spaces");
});

test("a server error gives the person a reference, and the log line carries the same id and no personal data", async () => {
  const realQuery = db.query;
  const captured = [];
  const realConsoleError = console.error;
  console.error = (line) => captured.push(String(line));
  db.query = function patched(sql, ...rest) {
    if (typeof sql === "string" && /COUNT\(\*\)::int AS n FROM applicants/.test(sql)) {
      throw Object.assign(new Error("boom: could not read maria.private@example.com"), { code: "XX000", detail: "secret detail 4455" });
    }
    return realQuery.call(this, sql, ...rest);
  };
  let res;
  try {
    res = await api("/api/applicants?search=maria.private@example.com", { Authorization: `Bearer ${token}` });
  } finally {
    db.query = realQuery;
    console.error = realConsoleError;
  }
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.error, "Something went wrong on our side. Please try again in a moment.");
  assert.equal(body.requestId, res.headers.get("x-request-id"));

  const line = captured.map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((l) => l?.event === "request.failed");
  assert.ok(line, `no structured log line in: ${captured.join(" | ")}`);
  assert.equal(line.level, "error");
  assert.equal(line.requestId, body.requestId);
  assert.equal(line.status, 500);
  assert.equal(line.path, "/api/applicants", "the query string is not logged");
  assert.equal(line.errorCode, "XX000");
  assert.ok(Number.isInteger(Number(line.userId)));
  assert.equal(captured.join("").includes("secret detail 4455"), false, "database 'detail' is not logged");
  assert.equal(JSON.stringify({ ...line, message: undefined }).includes("maria.private"), false, "no email address in the log fields");
});

test("/api/ready answers when the database does, with the schema step and no connection details", async () => {
  const res = await api("/api/ready");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(), ["database", "schemaVersion", "status"]);
  assert.equal(body.status, "ready");
  assert.equal(body.schemaVersion, EXPECTED_SCHEMA_VERSION);
});

test("/api/ready is not a ready sign when the database cannot answer", async () => {
  const realQuery = db.query;
  db.query = function broken(sql, ...rest) {
    if (typeof sql === "string" && sql.trim() === "SELECT 1") throw Object.assign(new Error("connection refused"), { dbUnavailable: true });
    return realQuery.call(this, sql, ...rest);
  };
  const realConsoleError = console.error;
  console.error = () => {};
  let res;
  try {
    res = await api("/api/ready");
  } finally {
    db.query = realQuery;
    console.error = realConsoleError;
  }
  assert.equal(res.status, 503);
  assert.equal((await res.json()).status, undefined);
});

test("the schema ledger lists every named step, once each, and survives being applied again", async () => {
  await applySchema(db);
  await applySchema(db);
  const { rows } = await db.query("SELECT version, name FROM schema_migrations WHERE version <= $1 ORDER BY version", [EXPECTED_SCHEMA_VERSION]);
  assert.deepEqual(rows.map((r) => ({ version: r.version, name: r.name })), SCHEMA_STEPS);
  assert.deepEqual(await checkSchemaVersion(db), { version: EXPECTED_SCHEMA_VERSION, expected: EXPECTED_SCHEMA_VERSION, ok: true, newer: false });
});

test("a database upgraded by a later release than the running code is noticed and logged", async () => {
  await db.query("INSERT INTO schema_migrations (version, name) VALUES ($1, 'future_step') ON CONFLICT DO NOTHING", [EXPECTED_SCHEMA_VERSION + 5]);
  const check = await checkSchemaVersion(db);
  assert.equal(check.newer, true);
  assert.equal(check.ok, false);
  const warnings = [];
  const realWarn = console.warn;
  console.warn = (line) => warnings.push(String(line));
  try {
    await applySchema(db);
  } finally {
    console.warn = realWarn;
    await db.query("DELETE FROM schema_migrations WHERE version > $1", [EXPECTED_SCHEMA_VERSION]);
  }
  const logged = JSON.parse(warnings.find((w) => w.includes("schema.newer_than_code")));
  assert.equal(logged.databaseVersion, EXPECTED_SCHEMA_VERSION + 5);
  assert.equal(logged.codeVersion, EXPECTED_SCHEMA_VERSION);
});
