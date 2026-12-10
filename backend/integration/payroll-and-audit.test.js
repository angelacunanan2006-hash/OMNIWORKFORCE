/**
 * Rules that protect money, hiring and roles, checked over HTTP and through the AI assistant's
 * tools:
 *   - payroll runs: Payroll Officers may review, only Admin Office may approve or pay, and the
 *     account that reviewed a run may not approve it (four eyes). The AI assistant follows the
 *     same rule because both use services/payrollRunRules.js.
 *   - hiring: only Admin Office decides a hire; Recruitment may only submit for approval.
 *   - audit log: refused attempts, job-posting changes and every AI assistant write are recorded.
 *
 * These tests are about what a signed-in person may do, not about signing in (auth-flow.test.js
 * covers that). So each account gets a normal session token signed with the test secret, which also
 * keeps the file independent of the two-step sign-in state other test files leave behind when they
 * share one real PostgreSQL database.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/payroll-and-audit.test.js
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
const { executeTool: runAssistantTool } = await import("../services/aiAgent.service.js");
// These tests are about what each ROLE may do through the assistant, so they act as if the person had
// already pressed Confirm. The approval step itself is tested in ai-approval.test.js.
const executeTool = (name, args, user) => runAssistantTool(name, args, user, { approved: true });
const { ROLES } = await import("../constants/roles.js");
const { checkPayrollStep, describeNextStep } = await import("../services/payrollRunRules.js");

const SECOND_ADMIN = "second.admin.rule.test@omniworkforce.ph";
const ROLE_TARGET = "ai.role.target.rule.test@omniworkforce.ph";
const NEW_PASSWORD = "Quartz-Lantern-8841-Walnut";

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.3.0.${ipCounter++}`;
const createdRuns = [];

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`); // forces database bootstrap
});

after(async () => {
  server?.close();
  // Leave a shared (real PostgreSQL) database as we found it.
  try {
    if (createdRuns.length) {
      await db.query("DELETE FROM payslips WHERE payroll_run_id = ANY($1::bigint[])", [createdRuns]);
      await db.query("DELETE FROM payroll_runs WHERE id = ANY($1::bigint[])", [createdRuns]);
    }
    await db.query("DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))", [[SECOND_ADMIN, ROLE_TARGET]]);
    await db.query("DELETE FROM users WHERE email = ANY($1::text[])", [[SECOND_ADMIN, ROLE_TARGET]]);
  } catch (err) {
    console.warn("cleanup skipped:", err.message);
  }
});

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

// A normal session for an existing account: the same token the server hands out after sign-in.
async function signIn(email) {
  const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email = $1", [email]);
  assert.ok(rows[0], `no account ${email}`);
  const { id, role, session_version } = rows[0];
  return jwt.sign({ id, email, role, sv: Number(session_version) || 0 }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: "10m",
  });
}

async function userRow(email) {
  const { rows } = await db.query("SELECT id, email, role FROM users WHERE email = $1", [email]);
  return rows[0];
}

async function waitForAuditRow(where, params, timeoutMs = 3000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { rows } = await db.query(`SELECT * FROM audit_logs WHERE ${where} ORDER BY id DESC LIMIT 1`, params);
    if (rows[0]) return rows[0];
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no audit entry where ${where} [${params}]`);
}

const LAST_DAY = { "01": "31", "02": "28", "03": "31" }; // 2027

async function createRun(token, month, half) {
  const first = half === 1;
  const body = {
    period_start: `2027-${month}-${first ? "01" : "16"}`,
    period_end: `2027-${month}-${first ? "15" : LAST_DAY[month]}`,
    payout_date: `2027-${month}-${first ? "20" : LAST_DAY[month]}`,
  };
  const r = await call("POST", "/api/payroll-runs", { token, body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  createdRuns.push(r.body.id);
  return r.body;
}

const step = (token, id, status) => call("PATCH", `/api/payroll-runs/${id}/status`, { token, body: { status } });

// ── the rule itself ──────────────────────────────────────────────────────────────────────────

test("the payroll step rule: who may review, approve and pay", () => {
  const reviewedBy3 = { status: "Reviewed", reviewed_by: 3 };
  assert.deepEqual(checkPayrollStep({ run: { status: "Draft" }, nextStatus: "Reviewed", user: { id: 1, role: ROLES.PAYROLL } }), { allowed: true });
  assert.deepEqual(checkPayrollStep({ run: { status: "Draft" }, nextStatus: "Reviewed", user: { id: 1, role: ROLES.ADMIN } }), { allowed: true });
  assert.equal(checkPayrollStep({ run: reviewedBy3, nextStatus: "Approved", user: { id: 1, role: ROLES.PAYROLL } }).code, "role");
  assert.equal(checkPayrollStep({ run: reviewedBy3, nextStatus: "Approved", user: { id: 3, role: ROLES.ADMIN } }).code, "same-person");
  assert.equal(checkPayrollStep({ run: reviewedBy3, nextStatus: "Approved", user: { id: "3", role: ROLES.ADMIN } }).code, "same-person", "ids compare as text too");
  assert.deepEqual(checkPayrollStep({ run: reviewedBy3, nextStatus: "Approved", user: { id: 4, role: ROLES.ADMIN } }), { allowed: true });
  assert.equal(checkPayrollStep({ run: { status: "Approved" }, nextStatus: "Paid", user: { id: 1, role: ROLES.PAYROLL } }).code, "role");
  for (const role of [ROLES.RECRUITERS_HR, ROLES.RECRUITMENT, ROLES.EMPLOYEE]) {
    assert.equal(checkPayrollStep({ run: { status: "Draft" }, nextStatus: "Reviewed", user: { id: 1, role } }).code, "role", role);
  }
  assert.equal(describeNextStep({ status: "Paid" }, { id: 1, role: ROLES.ADMIN }), null, "nothing after Paid");
  assert.equal(describeNextStep({ status: "Reviewed", reviewed_by: 1 }, { id: 1, role: ROLES.ADMIN }).allowed, false);
});

// ── payroll runs over HTTP ───────────────────────────────────────────────────────────────────

test("a Payroll Officer can review a run but cannot approve or pay it; Admin Office can", async () => {
  const payroll = await signIn("payroll@omniworkforce.ph");
  const admin = await signIn("admin@omniworkforce.ph");
  const adminRow = await userRow("admin@omniworkforce.ph");
  const run = await createRun(payroll, "01", 1);

  assert.equal((await step(payroll, run.id, "Reviewed")).status, 200);

  // The screen is told what this person may do next, and why not.
  const seenByPayroll = await call("GET", `/api/payroll-runs/${run.id}`, { token: payroll });
  assert.equal(seenByPayroll.body.next_step.status, "Approved");
  assert.equal(seenByPayroll.body.next_step.allowed, false);
  assert.match(seenByPayroll.body.next_step.reason, /Only Admin Office/);
  const seenByAdmin = await call("GET", `/api/payroll-runs/${run.id}`, { token: admin });
  assert.equal(seenByAdmin.body.next_step.allowed, true);

  const refusedApprove = await step(payroll, run.id, "Approved");
  assert.equal(refusedApprove.status, 403);
  assert.equal(refusedApprove.body.code, "role");
  assert.match(refusedApprove.body.error, /Only Admin Office/);
  const stillReviewed = await call("GET", `/api/payroll-runs/${run.id}`, { token: admin });
  assert.equal(stillReviewed.body.status, "Reviewed", "a refused step changes nothing");
  assert.equal(stillReviewed.body.approved_by, null);

  const approved = await step(admin, run.id, "Approved");
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(String(approved.body.approved_by), String(adminRow.id));

  assert.equal((await step(payroll, run.id, "Paid")).status, 403, "Payroll Officers cannot pay a run");
  const paid = await step(admin, run.id, "Paid");
  assert.equal(paid.status, 200);
  assert.equal(String(paid.body.paid_by), String(adminRow.id));
});

test("HR, Recruitment and Agent accounts cannot move a payroll run at all", async () => {
  const payroll = await signIn("payroll@omniworkforce.ph");
  const run = await createRun(payroll, "01", 2);
  for (const email of ["hr@omniworkforce.ph", "recruitment@omniworkforce.ph", "employee@omniworkforce.ph"]) {
    const token = await signIn(email);
    assert.equal((await step(token, run.id, "Reviewed")).status, 403, email);
  }
  const check = await call("GET", `/api/payroll-runs/${run.id}`, { token: payroll });
  assert.equal(check.body.status, "Draft");
});

test("the account that reviewed a run cannot also approve it; a different Admin can", async () => {
  const admin = await signIn("admin@omniworkforce.ph");
  const created = await call("POST", "/api/users", {
    token: admin,
    body: { email: SECOND_ADMIN, role: ROLES.ADMIN, password: NEW_PASSWORD },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const second = await signIn(SECOND_ADMIN);
  const secondRow = await userRow(SECOND_ADMIN);

  const run = await createRun(admin, "02", 1);
  assert.equal((await step(admin, run.id, "Reviewed")).status, 200);

  const sameOne = await step(admin, run.id, "Approved");
  assert.equal(sameOne.status, 403);
  assert.equal(sameOne.body.code, "same-person");
  assert.match(sameOne.body.error, /different Admin Office account/);
  const hint = await call("GET", `/api/payroll-runs/${run.id}`, { token: admin });
  assert.equal(hint.body.next_step.allowed, false);
  assert.match(hint.body.next_step.reason, /cannot also approve/);

  const other = await step(second, run.id, "Approved");
  assert.equal(other.status, 200, JSON.stringify(other.body));
  assert.equal(String(other.body.approved_by), String(secondRow.id));
});

test("refused payroll steps are written to the audit log as denied", async () => {
  const payroll = await userRow("payroll@omniworkforce.ph");
  const row = await waitForAuditRow(
    "action = 'payroll_run.status_change' AND outcome = 'denied' AND actor_id = $1",
    [payroll.id]
  );
  assert.equal(row.actor_email, "payroll@omniworkforce.ph");
  assert.equal(row.entity_type, "payroll_run");
});

// ── hiring decisions ─────────────────────────────────────────────────────────────────────────

test("only Admin Office decides a hire; Recruitment can only submit for approval", async () => {
  const hr = await signIn("hr@omniworkforce.ph");
  const recruitment = await signIn("recruitment@omniworkforce.ph");
  const admin = await signIn("admin@omniworkforce.ph");

  const made = await call("POST", "/api/applicants", { token: hr, body: { name: "Rule Check Candidate" } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.id;
  const patch = (token, body) => call("PATCH", `/api/applicants/${id}`, { token, body });

  assert.equal((await patch(hr, { bpo_status: "Hired & Onboarded" })).status, 403);
  assert.equal((await patch(hr, { bpo_status: "Verified by Admin" })).status, 403);

  assert.equal((await patch(recruitment, { bpo_status: "Hired" })).status, 403);
  assert.equal((await patch(recruitment, { notes: "changing other fields" })).status, 403, "Recruitment may only submit for approval");
  assert.equal((await patch(recruitment, { bpo_status: "Pending Admin Hiring Approval" })).status, 200);

  const decided = await patch(admin, { bpo_status: "Hired & Onboarded" });
  assert.equal(decided.status, 200);
  assert.equal(decided.body.bpo_status, "Hired & Onboarded");

  assert.equal((await patch(hr, { bpo_status: "Rejected" })).status, 403, "nobody but Admin can undo a decision");
  assert.equal((await call("DELETE", `/api/applicants/${id}`, { token: hr })).status, 403);
  assert.equal((await call("DELETE", `/api/applicants/${id}`, { token: admin })).status, 204);
});

// ── job postings are audited ─────────────────────────────────────────────────────────────────

test("job-posting changes are audited, including refused attempts", async () => {
  const admin = await signIn("admin@omniworkforce.ph");
  const hr = await signIn("hr@omniworkforce.ph");

  const refused = await call("POST", "/api/job-postings", { token: hr, body: { title: "Not allowed", department: "Ops" } });
  assert.equal(refused.status, 403);
  const denied = await waitForAuditRow("action = 'job_posting.create' AND outcome = 'denied' AND actor_email = $1", ["hr@omniworkforce.ph"]);
  assert.equal(denied.entity_type, "job_posting");

  const made = await call("POST", "/api/job-postings", { token: admin, body: { title: "Audit Check Posting", department: "Ops" } });
  assert.equal(made.status, 201);
  await waitForAuditRow("action = 'job_posting.create' AND outcome = 'success' AND actor_email = $1", ["admin@omniworkforce.ph"]);

  const changed = await call("PATCH", `/api/job-postings/${made.body.id}`, { token: admin, body: { status: "Paused" } });
  assert.equal(changed.status, 200);
  const updateRow = await waitForAuditRow("action = 'job_posting.update' AND entity_id = $1", [String(made.body.id)]);
  assert.deepEqual(updateRow.details.fields, ["status"], "field names are kept, values are not");

  assert.equal((await call("DELETE", `/api/job-postings/${made.body.id}`, { token: admin })).status, 204);
  await waitForAuditRow("action = 'job_posting.delete' AND entity_id = $1", [String(made.body.id)]);
});

// ── the AI assistant ─────────────────────────────────────────────────────────────────────────

test("the AI assistant cannot change roles for non-Admins, and every attempt is logged", async () => {
  const admin = await signIn("admin@omniworkforce.ph");
  const created = await call("POST", "/api/users", {
    token: admin,
    body: { email: ROLE_TARGET, role: ROLES.EMPLOYEE, password: NEW_PASSWORD },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const target = await userRow(ROLE_TARGET);
  const hr = await userRow("hr@omniworkforce.ph");
  const adminRow = await userRow("admin@omniworkforce.ph");

  const refused = await executeTool("update_user_role", { userId: target.id, newRole: ROLES.RECRUITMENT }, hr);
  assert.equal(refused.mutated, false);
  assert.match(refused.data.error, /Only Admin Office/);
  assert.equal((await userRow(ROLE_TARGET)).role, ROLES.EMPLOYEE, "role is unchanged");
  const failed = await waitForAuditRow("action = 'ai_agent.update_user_role' AND outcome = 'failure' AND actor_id = $1", [hr.id]);
  assert.equal(failed.details.via, "ai_assistant");
  assert.equal(failed.entity_type, "user");

  const self = await executeTool("update_user_role", { userId: adminRow.id, newRole: ROLES.EMPLOYEE }, adminRow);
  assert.equal(self.mutated, false, "nobody changes their own role, assistant or not");

  const allowed = await executeTool("update_user_role", { userId: target.id, newRole: ROLES.RECRUITMENT }, adminRow);
  assert.equal(allowed.mutated, true);
  assert.equal((await userRow(ROLE_TARGET)).role, ROLES.RECRUITMENT);
  const done = await waitForAuditRow("action = 'ai_agent.update_user_role' AND outcome = 'success' AND actor_id = $1", [adminRow.id]);
  assert.equal(done.entity_id, String(target.id));
  assert.deepEqual(done.details.fields, ["userId", "newRole"]);
  assert.ok(!JSON.stringify(done.details).includes(ROLES.RECRUITMENT), "the new value is not stored, only the field names");
});

test("the AI assistant follows the same payroll rule as the screens, and logs it", async () => {
  const payroll = await signIn("payroll@omniworkforce.ph");
  const payrollRow = await userRow("payroll@omniworkforce.ph");
  const adminRow = await userRow("admin@omniworkforce.ph");
  const secondRow = await userRow(SECOND_ADMIN);
  const employeeRow = await userRow("employee@omniworkforce.ph");

  const run = await createRun(payroll, "03", 1);
  const advance = (user, nextStatus) => executeTool("advance_payroll_run_status", { runId: run.id, nextStatus }, user);

  assert.equal((await advance(payrollRow, "Reviewed")).mutated, true);
  const noApprove = await advance(payrollRow, "Approved");
  assert.equal(noApprove.mutated, false);
  assert.match(noApprove.data.error, /Only Admin Office/);

  // The Admin who reviews through the assistant cannot approve the same run.
  assert.equal((await db.query("SELECT status FROM payroll_runs WHERE id = $1", [run.id])).rows[0].status, "Reviewed");
  const run2 = await createRun(payroll, "03", 2);
  const advance2 = (user, nextStatus) => executeTool("advance_payroll_run_status", { runId: run2.id, nextStatus }, user);
  assert.equal((await advance2(adminRow, "Reviewed")).mutated, true);
  const sameOne = await advance2(adminRow, "Approved");
  assert.equal(sameOne.mutated, false);
  assert.match(sameOne.data.error, /different Admin Office account/);
  assert.equal((await advance2(secondRow, "Approved")).mutated, true);
  assert.equal((await advance(adminRow, "Approved")).mutated, true, "a different person than the reviewer may approve");

  const logged = await waitForAuditRow(
    "action = 'ai_agent.advance_payroll_run_status' AND outcome = 'failure' AND actor_id = $1",
    [payrollRow.id]
  );
  assert.equal(logged.entity_type, "payroll_run");
  assert.equal(logged.entity_id, String(run.id));

  // An Agent account has no payroll powers through the assistant either, and that is logged.
  const employee = await executeTool("update_payroll_record", { recordId: 1, status: "Auto-Synced" }, employeeRow);
  assert.equal(employee.mutated, false);
  await waitForAuditRow("action = 'ai_agent.update_payroll_record' AND outcome = 'failure' AND actor_id = $1", [employeeRow.id]);
});

test("reading through the AI assistant leaves no audit entry; only changes do", async () => {
  const adminRow = await userRow("admin@omniworkforce.ph");
  const count = async () => (await db.query("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'ai_agent.list_job_postings'")).rows[0].n;
  const before = await count();
  const read = await executeTool("list_job_postings", {}, adminRow);
  assert.equal(read.mutated, false);
  assert.equal(await count(), before);
});
