/**
 * Long lists are returned a page at a time (applicants, payroll records, payroll runs, Main Board
 * posts, notifications): the answer stays a plain array, and headers say how many rows exist.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/list-limits.test.js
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
const { LIST_LIMITS } = await import("../services/listLimit.js");

let server;
let base;
let token;
let adminId;
let ipCounter = 10;
const freshIp = () => `10.6.0.${ipCounter++}`;
const madeRuns = [];
const madeNotes = [];

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
  const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email = 'admin@omniworkforce.ph'");
  adminId = rows[0].id;
  token = jwt.sign({ id: rows[0].id, email: rows[0].email, role: rows[0].role, sv: Number(rows[0].session_version) || 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "10m" });

  // Enough rows to page through: three payroll runs and four notifications.
  for (const [start, end, pay] of [["2029-01-01", "2029-01-15", "2029-01-20"], ["2029-01-16", "2029-01-31", "2029-02-05"], ["2029-02-01", "2029-02-15", "2029-02-20"]]) {
    const res = await get("POST", "/api/payroll-runs", { period_start: start, period_end: end, payout_date: pay });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    madeRuns.push(res.body.id);
  }
  for (let i = 1; i <= 4; i += 1) {
    const { rows: made } = await db.query("INSERT INTO notifications (user_id, title, description) VALUES ($1, $2, 'paging test') RETURNING id", [adminId, `Paging test ${i}`]);
    madeNotes.push(made[0].id);
  }
});

after(async () => {
  server?.close();
  try {
    if (madeRuns.length) {
      await db.query("DELETE FROM payslips WHERE payroll_run_id = ANY($1::bigint[])", [madeRuns]);
      await db.query("DELETE FROM payroll_runs WHERE id = ANY($1::bigint[])", [madeRuns]);
    }
    if (madeNotes.length) await db.query("DELETE FROM notifications WHERE id = ANY($1::bigint[])", [madeNotes]);
  } catch (err) {
    console.warn("cleanup skipped:", err.message);
  }
});

async function get(method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Forwarded-For": freshIp() },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}

const LISTS = [
  ["/api/applicants", LIST_LIMITS.applicants],
  ["/api/payroll", LIST_LIMITS.payrollRecords],
  ["/api/payroll-runs", LIST_LIMITS.payrollRuns],
  ["/api/posts", LIST_LIMITS.posts],
  ["/api/notifications", LIST_LIMITS.notifications],
];

for (const [path, { defaultLimit, maxLimit }] of LISTS) {
  test(`${path} is paged: plain array, total in a header, limit never above the maximum`, async () => {
    const all = await get("GET", path);
    assert.equal(all.status, 200);
    assert.ok(Array.isArray(all.body), "still a plain array");
    const total = Number(all.headers.get("x-total-count"));
    assert.ok(Number.isInteger(total) && total >= all.body.length);
    assert.equal(all.headers.get("x-page-limit"), String(defaultLimit));
    assert.equal(all.headers.get("x-has-more"), String(all.body.length < total));
    assert.ok(all.body.length <= defaultLimit);

    const huge = await get("GET", `${path}?limit=100000000&offset=-3`);
    assert.equal(huge.headers.get("x-page-limit"), String(maxLimit), "the limit is clamped, not obeyed");
    const junk = await get("GET", `${path}?limit=abc&offset=zzz`);
    assert.equal(junk.status, 200);
    assert.equal(junk.headers.get("x-page-limit"), String(defaultLimit));
  });
}

for (const path of ["/api/payroll-runs", "/api/notifications"]) {
  test(`${path} can be read one row at a time, newest first, with no overlaps`, async () => {
    const one = await get("GET", `${path}?limit=1&offset=0`);
    const two = await get("GET", `${path}?limit=1&offset=1`);
    const three = await get("GET", `${path}?limit=2&offset=0`);
    assert.equal(one.body.length, 1);
    assert.equal(two.body.length, 1);
    assert.equal(one.headers.get("x-has-more"), "true");
    assert.notEqual(one.body[0].id, two.body[0].id);
    assert.deepEqual(three.body.map((r) => r.id), [one.body[0].id, two.body[0].id], "pages line up with one big read");
    const total = Number(one.headers.get("x-total-count"));
    const last = await get("GET", `${path}?limit=1&offset=${total - 1}`);
    assert.equal(last.body.length, 1);
    assert.equal(last.headers.get("x-has-more"), "false");
    const beyond = await get("GET", `${path}?limit=5&offset=${total + 10}`);
    assert.deepEqual(beyond.body, []);
  });
}

test("Main Board pages carry the right reactions and files for just their own posts", async () => {
  const first = await get("GET", "/api/posts?limit=1");
  assert.equal(first.body.length, 1);
  const post = first.body[0];
  assert.ok(post.reactions && typeof post.reactions.like.count === "number");
  const full = await get("GET", "/api/posts");
  const same = full.body.find((p) => p.id === post.id);
  assert.deepEqual(post.reactions, same.reactions);
  assert.deepEqual(post.attachments || [], same.attachments || []);
});

test("an out-of-range page of notifications leaves 'mark all read' working", async () => {
  const res = await get("PATCH", "/api/notifications/read-all");
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body) && res.body.every((n) => n.is_read));
});
