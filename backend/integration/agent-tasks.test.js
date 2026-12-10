/**
 * BPO work queue over HTTP: the Agent/Employee sees their own tasks, Admin and HR assign work,
 * and nobody can read or change someone else's queue.
 *
 * Same stand-in for the human check (CAPTCHA) as the sign-in test: the puzzle is not solved or
 * bypassed, the module is swapped so the test can reach the endpoints behind it.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/agent-tasks.test.js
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
delete process.env.SEED_DEMO_TASKS;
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
const { seedDemoAgentTasks, DEMO_AGENT_TASKS } = await import("../services/agentTaskSeed.js");

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.2.0.${ipCounter++}`;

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
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function signIn(email, password = "test") {
  const r = await call("POST", "/api/users/login", { body: { email, password, captchaToken: CAPTCHA_OK } });
  assert.equal(r.status, 200, `${email}: ${JSON.stringify(r.body)}`);
  return r.body.token;
}

async function waitForAudit(action, timeoutMs = 3000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { rows } = await db.query("SELECT count(*)::int AS n FROM audit_logs WHERE action = $1", [action]);
    if (rows[0].n > 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no audit entry for ${action}`);
}

test("a new database gives the demo agent a realistic BPO work queue", async () => {
  const agent = await signIn("employee@omniworkforce.ph");
  const r = await call("GET", "/api/agent-tasks", { token: agent });
  assert.equal(r.status, 200);
  assert.equal(r.body.canAssign, false);
  assert.equal(r.body.tasks.length, DEMO_AGENT_TASKS.length);
  assert.ok(r.body.tasks.every((task) => task.assignee_email === "employee@omniworkforce.ph"));
  const kinds = new Set(r.body.tasks.map((task) => task.category));
  for (const kind of ["Customer Queue", "Quality & Coaching", "Training & Compliance", "Back-office", "Scheduling"]) {
    assert.ok(kinds.has(kind), `missing ${kind}`);
  }
  // open work comes first, finished work last
  const statuses = r.body.tasks.map((task) => task.status);
  assert.equal(statuses.at(-1), "Done");
  assert.equal(r.body.summary.total, DEMO_AGENT_TASKS.length);
  assert.ok(r.body.summary.overdue >= 1);
});

test("seeding again changes nothing", async () => {
  const added = await seedDemoAgentTasks(db, ["employee@omniworkforce.ph"]);
  assert.equal(added, 0);
  const { rows } = await db.query("SELECT count(*)::int AS n FROM agent_tasks");
  assert.equal(rows[0].n, DEMO_AGENT_TASKS.length);
});

test("only Admin and HR see everyone's tasks and can assign; other roles are refused", async () => {
  const agent = await signIn("employee@omniworkforce.ph");
  assert.equal((await call("GET", "/api/agent-tasks/agents", { token: agent })).status, 403);
  assert.equal(
    (await call("POST", "/api/agent-tasks", { token: agent, body: { assignedTo: 1, title: "Give myself work" } })).status,
    403
  );
  assert.equal((await call("GET", "/api/agent-tasks")).status, 401);

  const payroll = await signIn("payroll@omniworkforce.ph");
  assert.equal((await call("GET", "/api/agent-tasks", { token: payroll })).status, 403);

  const hr = await signIn("hr@omniworkforce.ph");
  const all = await call("GET", "/api/agent-tasks", { token: hr });
  assert.equal(all.status, 200);
  assert.equal(all.body.canAssign, true);
  const agents = await call("GET", "/api/agent-tasks/agents", { token: hr });
  assert.deepEqual(agents.body.agents.map((a) => a.email), ["employee@omniworkforce.ph"]);
});

test("HR assigns a task, the agent is told, and bad input is refused", async () => {
  const hr = await signIn("hr@omniworkforce.ph");
  const agent = await signIn("employee@omniworkforce.ph");
  const agents = (await call("GET", "/api/agent-tasks/agents", { token: hr })).body.agents;

  const bad = await call("POST", "/api/agent-tasks", { token: hr, body: { assignedTo: agents[0].id, title: "x", priority: "Soon" } });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.errors.length >= 2);

  // an HR account is not a work-queue agent
  const hrUser = await db.query("SELECT id FROM users WHERE email = 'hr@omniworkforce.ph'");
  const wrongPerson = await call("POST", "/api/agent-tasks", { token: hr, body: { assignedTo: Number(hrUser.rows[0].id), title: "Take calls" } });
  assert.equal(wrongPerson.status, 400);
  const missing = await call("POST", "/api/agent-tasks", { token: hr, body: { assignedTo: 999999, title: "Take calls" } });
  assert.equal(missing.status, 400);

  const made = await call("POST", "/api/agent-tasks", {
    token: hr,
    body: {
      assignedTo: agents[0].id,
      title: "Handle the overnight escalation queue",
      description: "Work the escalations flagged by the night shift.",
      category: "Customer Queue",
      priority: "Urgent",
      dueAt: new Date(Date.now() + 3600_000).toISOString(),
    },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.task.status, "To Do");
  assert.equal(made.body.task.assignee_email, "employee@omniworkforce.ph");
  assert.equal(made.body.task.assigner_email, "hr@omniworkforce.ph");

  const mine = await call("GET", "/api/agent-tasks", { token: agent });
  assert.ok(mine.body.tasks.some((task) => task.title === "Handle the overnight escalation queue"));

  const notes = await call("GET", "/api/notifications", { token: agent });
  assert.ok(JSON.stringify(notes.body).includes("New task in your queue"));
  await waitForAudit("agent_task.create");
});

test("the agent moves a task along, and finishing it tells the person who assigned it", async () => {
  const hr = await signIn("hr@omniworkforce.ph");
  const agent = await signIn("employee@omniworkforce.ph");
  const queue = (await call("GET", "/api/agent-tasks", { token: agent })).body.tasks;
  const task = queue.find((t) => t.status === "To Do");

  const started = await call("PATCH", `/api/agent-tasks/${task.id}/status`, { token: agent, body: { status: "In Progress" } });
  assert.equal(started.status, 200);
  assert.equal(started.body.task.status, "In Progress");
  assert.equal(started.body.task.completed_at, null);

  const done = await call("PATCH", `/api/agent-tasks/${task.id}/status`, { token: agent, body: { status: "Done" } });
  assert.equal(done.body.task.status, "Done");
  assert.ok(done.body.task.completed_at);

  const hrNotes = await call("GET", "/api/notifications", { token: hr });
  assert.ok(JSON.stringify(hrNotes.body).includes("Task completed"));

  const reopened = await call("PATCH", `/api/agent-tasks/${task.id}/status`, { token: agent, body: { status: "To Do" } });
  assert.equal(reopened.body.task.completed_at, null);

  assert.equal((await call("PATCH", `/api/agent-tasks/${task.id}/status`, { token: agent, body: { status: "Finished" } })).status, 400);
  assert.equal((await call("PATCH", "/api/agent-tasks/abc/status", { token: agent, body: { status: "Done" } })).status, 400);
  assert.equal((await call("PATCH", "/api/agent-tasks/999999/status", { token: agent, body: { status: "Done" } })).status, 404);
  await waitForAudit("agent_task.status");
});

test("one agent cannot see or change another agent's tasks", async () => {
  const admin = await signIn("admin@omniworkforce.ph");
  const created = await call("POST", "/api/users", {
    token: admin,
    body: { email: "agent2@omniworkforce.ph", role: "Agent/Employee", password: "Sup3r-secret-pass" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const second = await signIn("agent2@omniworkforce.ph", "Sup3r-secret-pass");

  const empty = await call("GET", "/api/agent-tasks", { token: second });
  assert.equal(empty.body.tasks.length, 0);

  const firstAgent = await signIn("employee@omniworkforce.ph");
  const someTask = (await call("GET", "/api/agent-tasks", { token: firstAgent })).body.tasks[0];
  const poke = await call("PATCH", `/api/agent-tasks/${someTask.id}/status`, { token: second, body: { status: "Done" } });
  assert.equal(poke.status, 404);
  const after = await db.query("SELECT status FROM agent_tasks WHERE id = $1", [someTask.id]);
  assert.equal(after.rows[0].status, someTask.status);

  // the new agent now shows up in the assign list for admin
  const agents = await call("GET", "/api/agent-tasks/agents", { token: admin });
  assert.ok(agents.body.agents.some((a) => a.email === "agent2@omniworkforce.ph"));
});
