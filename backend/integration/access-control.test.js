/**
 * Who may call what. Two checks that guard the whole API:
 *   1. every route that is not a sign-in step refuses a request with no sign-in (401);
 *   2. the sensitive routes answer each of the five roles exactly as the README's role table says.
 * Adding a route file without listing it below fails the test, so new code cannot slip through.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/access-control.test.js
 */
import test, { after, before, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
const { ROLES } = await import("../constants/roles.js");

const routerFiles = {
  "/api/users": "users",
  "/api/applicants": "applicants",
  "/api/payroll": "payroll",
  "/api/posts": "posts",
  "/api/emails": "emails",
  "/api/notifications": "notifications",
  "/api/job-postings": "jobPostings",
  "/api/conversations": "conversations",
  "/api/ai-agent": "aiAgent",
  "/api/human-agent": "humanAgent",
  "/api/agent-tasks": "agentTasks",
  "/api/analytics": "analytics",
  "/api/payroll-runs": "payrollRuns",
  "/api/audit-logs": "audit",
  "/api/privacy": "privacy",
};

// The only routes that may be called without being signed in: the sign-in steps themselves.
const PUBLIC = new Set([
  "GET /api/users/setup-status",
  "POST /api/users/setup-claim",
  "GET /api/users/captcha",
  "POST /api/users/captcha/verify",
  "POST /api/users/login",
  "POST /api/users/login/mfa",
  "POST /api/users/password/forgot",
  "POST /api/users/password/reset",
]);

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.4.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}`;

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
});
after(() => server?.close());

async function request(method, url, { token, body } = {}) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Forwarded-For": freshIp(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  await res.text();
  return res.status;
}

async function signIn(email) {
  const res = await fetch(`${base}/api/users/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": freshIp() },
    body: JSON.stringify({ email, password: "test", captchaToken: CAPTCHA_OK }),
  });
  const json = await res.json();
  assert.equal(res.status, 200, `${email}: ${JSON.stringify(json)}`);
  return json.token;
}

function listRoutes(router, prefix) {
  const found = [];
  for (const layer of router.stack) {
    if (!layer.route) continue;
    const url = (prefix + layer.route.path).replace(/\/$/, "").replace(/:[A-Za-z]+/g, "1");
    for (const method of Object.keys(layer.route.methods)) found.push({ method: method.toUpperCase(), url, pattern: prefix + layer.route.path });
  }
  return found;
}

test("every route file is covered by this test", () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../routes");
  const onDisk = fs.readdirSync(dir).filter((f) => f.endsWith(".routes.js")).map((f) => f.replace(".routes.js", "")).sort();
  assert.deepEqual(Object.values(routerFiles).sort(), onDisk);
});

test("no route except the sign-in steps answers a request that is not signed in", async () => {
  let checked = 0;
  for (const [prefix, file] of Object.entries(routerFiles)) {
    const router = (await import(`../routes/${file}.routes.js`)).default;
    for (const route of listRoutes(router, prefix)) {
      if (PUBLIC.has(`${route.method} ${route.pattern}`)) continue;
      const status = await request(route.method, route.url, { body: route.method === "GET" || route.method === "DELETE" ? undefined : {} });
      assert.equal(status, 401, `${route.method} ${route.pattern} answered ${status} without a sign-in`);
      checked += 1;
    }
  }
  assert.ok(checked > 60, `only ${checked} routes were checked`);
});

const { ADMIN, RECRUITERS_HR: HR, RECRUITMENT: REC, PAYROLL, EMPLOYEE } = ROLES;
const MATRIX = [
  ["GET", "/api/users", undefined, [ADMIN, HR]],
  ["DELETE", "/api/users/999999", undefined, [ADMIN, HR]],
  ["PATCH", "/api/users/999999/password", {}, [ADMIN]],
  ["DELETE", "/api/users/999999/mfa", undefined, [ADMIN]],
  ["GET", "/api/audit-logs", undefined, [ADMIN]],
  ["POST", "/api/privacy/export", {}, [ADMIN]],
  ["POST", "/api/privacy/erase", {}, [ADMIN]],
  ["GET", "/api/payroll", undefined, [ADMIN, PAYROLL]],
  ["GET", "/api/payroll-runs", undefined, [ADMIN, PAYROLL]],
  ["POST", "/api/payroll-runs", {}, [ADMIN, PAYROLL]],
  ["GET", "/api/payroll-runs/me/payslips", undefined, [ADMIN, HR, REC, PAYROLL, EMPLOYEE]],
  ["GET", "/api/applicants", undefined, [ADMIN, HR, REC]],
  ["DELETE", "/api/applicants/999999", undefined, [ADMIN]],
  ["GET", "/api/job-postings", undefined, [ADMIN, HR, REC]],
  ["POST", "/api/job-postings", {}, [ADMIN]],
  ["POST", "/api/posts", { body: "" }, [ADMIN, HR, PAYROLL]],
  ["DELETE", "/api/posts/999999", undefined, [ADMIN]],
  ["GET", "/api/agent-tasks", undefined, [ADMIN, HR, EMPLOYEE, REC, PAYROLL]], // every role has its own queue
  ["POST", "/api/agent-tasks", {}, [ADMIN, HR]],
  ["GET", "/api/agent-tasks/agents", undefined, [ADMIN, HR]],
  // open to every signed-in role
  ["GET", "/api/posts", undefined, [ADMIN, HR, REC, PAYROLL, EMPLOYEE]],
  ["GET", "/api/emails", undefined, [ADMIN, HR, REC, PAYROLL, EMPLOYEE]],
  ["GET", "/api/notifications", undefined, [ADMIN, HR, REC, PAYROLL, EMPLOYEE]],
  ["GET", "/api/human-agent/overview", undefined, [ADMIN, HR, REC, PAYROLL, EMPLOYEE]],
];

test("each role gets exactly the access the role table promises", async () => {
  const accounts = {
    [ADMIN]: "admin@omniworkforce.ph",
    [HR]: "hr@omniworkforce.ph",
    [REC]: "recruitment@omniworkforce.ph",
    [PAYROLL]: "payroll@omniworkforce.ph",
    [EMPLOYEE]: "employee@omniworkforce.ph",
  };
  const tokens = {};
  for (const [role, email] of Object.entries(accounts)) tokens[role] = await signIn(email);

  const mistakes = [];
  for (const [method, url, body, allowed] of MATRIX) {
    for (const role of Object.keys(accounts)) {
      const status = await request(method, url, { token: tokens[role], body });
      const refused = status === 403;
      if (allowed.includes(role) === refused) {
        mistakes.push(`${method} ${url} as ${role}: got ${status}, ${allowed.includes(role) ? "should be allowed" : "should be refused"}`);
      }
    }
  }
  assert.deepEqual(mistakes, []);
});
