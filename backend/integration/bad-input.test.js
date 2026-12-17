/**
 * Bad input must never make the server fail.
 *
 * A security review sent odd input to every API route: an id like 99999999999999999999 (too big for
 * the database column), text with a hidden null character, broken JSON, wrong types. About 30
 * routes answered "Internal server error" (500) when they should have said "that is invalid" (400).
 * Now the central error handler turns those database complaints into 400 answers.
 *
 * This test finds every route by reading the route files, so a new route is covered automatically.
 * It sends the odd input as two different roles and expects no 5xx answer and no leaked internals.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/bad-input.test.js
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
delete process.env.GEMINI_API_KEY;
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.ADMIN_INITIAL_PASSWORD;
delete process.env.STAFF_INITIAL_PASSWORD;
delete process.env.SMTP_HOST;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

const app = (await import("../../api/index.js")).default;
const db = (await import("../config/db.js")).default;
const { ROLES } = await import("../constants/roles.js");

const MOUNT = {
  "users.routes.js": "/api/users", "applicants.routes.js": "/api/applicants", "payroll.routes.js": "/api/payroll",
  "posts.routes.js": "/api/posts", "emails.routes.js": "/api/emails", "notifications.routes.js": "/api/notifications",
  "jobPostings.routes.js": "/api/job-postings", "conversations.routes.js": "/api/conversations",
  "payrollRuns.routes.js": "/api/payroll-runs", "agentTasks.routes.js": "/api/agent-tasks", "aiAgent.routes.js": "/api/ai-agent",
  "humanAgent.routes.js": "/api/human-agent", "analytics.routes.js": "/api/analytics", "audit.routes.js": "/api/audit-logs",
  "privacy.routes.js": "/api/privacy",
};
// Signing out would cancel the token the test is using.
const SKIP = new Set(["POST /api/users/logout", "POST /api/users/me/sign-out-everywhere"]);

const routes = [];
for (const [file, prefix] of Object.entries(MOUNT)) {
  const source = fs.readFileSync(path.join("backend/routes", file), "utf8");
  for (const m of source.matchAll(/router\.(get|post|put|patch|delete)\(\s*["']([^"']*)["']/g)) {
    const pattern = `${prefix}${m[2] === "/" ? "" : m[2]}`;
    if (!SKIP.has(`${m[1].toUpperCase()} ${pattern}`)) routes.push({ method: m[1].toUpperCase(), pattern });
  }
}

const KEYS = ["email", "password", "newPassword", "currentPassword", "name", "title", "message", "subject", "body", "content", "role", "status", "stage", "amount", "id", "userId", "applicantId", "date", "startDate", "endDate", "period", "notes", "description", "attachments", "image", "recipients", "to", "text", "emoji", "priority", "department", "assigneeId", "decision", "approvalId", "code", "token", "position", "salary", "type", "folder", "ids"];
const everyFieldIs = (value) => JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, value])));
const BODIES = ["{}", "[]", '"just text"', "{bad json", everyFieldIs(null), everyFieldIs(-1), everyFieldIs("\u0000"), everyFieldIs("x".repeat(5000)), everyFieldIs({ a: [1] }), everyFieldIs("1; DROP TABLE users; --"), everyFieldIs("9".repeat(40))];
const IDS = ["abc", "0", "-1", "99999999999999999999", "1;DROP TABLE users", "%00", "%E0%A4%A"];
const QUERIES = ["", "?limit=abc&offset=-1&page=0&q='&sort=;--", "?limit=999999999999&status[]=x&folder[a]=1"];
const LEAKS = /node_modules|\.js:\d+|\bat \w+ \(|syntax error at|relation ".*" does not exist|column ".*"|SQLSTATE|PGlite|"stack"/i;

let server;
let base;
let ipCounter = 1;
const tokens = {};
const freshIp = () => `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter++ & 255}`;

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`); // forces database bootstrap
  const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email LIKE '%@omniworkforce.ph' ORDER BY id");
  for (const r of rows) {
    tokens[r.role] = jwt.sign({ id: r.id, email: r.email, role: r.role, sv: Number(r.session_version) || 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "30m" });
  }
});
after(() => server?.close());

test("odd input to every route never causes a server error or leaks internals", { timeout: 600000 }, async () => {
  assert.ok(routes.length >= 80, `found ${routes.length} routes`);
  const problems = new Map();
  let sent = 0;

  async function send(role, method, url, body) {
    sent += 1;
    const res = await fetch(`${base}${url}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens[role]}`, "X-Forwarded-For": freshIp() },
      body: method === "GET" ? undefined : body,
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let problem = null;
    if (res.status >= 500) {
      // Password reset by email says 503 when no mail server is set up, and the AI email helper says 503 when no
      // Gemini key is set: honest, planned answers (the fuzz run has no key).
      const planned =
        res.status === 503 &&
        (/mail-not-configured/.test(text) || (/\/api\/ai-agent\/email-draft$/.test(url) && /AI service credentials/.test(text)));
      if (!planned) problem = `status ${res.status}: ${text.slice(0, 120)}`;
    } else if (LEAKS.test(text)) {
      problem = `leaked internals: ${text.slice(0, 160)}`;
    }
    if (problem) {
      const key = `${method} ${url.replace(/\?.*/, "")} (${role})`;
      if (!problems.has(key)) problems.set(key, problem);
    }
  }

  for (const role of [ROLES.ADMIN, ROLES.EMPLOYEE]) {
    assert.ok(tokens[role], `a seeded ${role} account exists`);
    for (const route of routes) {
      const urls = route.pattern.includes(":") ? IDS.map((id) => route.pattern.replace(/:[A-Za-z]+/g, id)) : [route.pattern];
      for (const url of urls) {
        if (route.method === "GET" || route.method === "DELETE") {
          for (const q of QUERIES) await send(role, route.method, url + q);
        }
        if (route.method !== "GET") {
          for (const body of route.pattern.includes(":") ? BODIES.slice(0, 1).concat(BODIES.slice(4, 8)) : BODIES) await send(role, route.method, url, body);
        }
      }
    }
  }

  const report = [...problems].map(([where, what]) => `  ${where} -> ${what}`).join("\n");
  assert.equal(problems.size, 0, `${problems.size} routes failed on odd input (${sent} requests sent):\n${report}`);
});
