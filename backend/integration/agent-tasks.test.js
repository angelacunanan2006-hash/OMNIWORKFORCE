/**
 * BPO work queue over HTTP: every role has its own task list, Admin and HR also see everyone's and
 * assign work (HR never upwards to Admin), and nobody can read or change someone else's queue.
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
const { applySchema } = await import("../config/initDb.js");
const { seedDemoAgentTasks, DEMO_AGENT_TASKS, DEMO_TASKS_BY_ROLE, DEMO_TASK_COUNT } = await import("../services/agentTaskSeed.js");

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
  const everyone = ["admin", "hr", "recruitment", "payroll", "employee"].map((who) => `${who}@omniworkforce.ph`);
  const added = await seedDemoAgentTasks(db, everyone);
  assert.equal(added, 0);
  const { rows } = await db.query("SELECT count(*)::int AS n FROM agent_tasks");
  assert.equal(rows[0].n, DEMO_TASK_COUNT);
});

test("every role starts with its own BPO task list, and sees only its own", async () => {
  const expected = [
    ["admin@omniworkforce.ph", "Admin Office", true],
    ["hr@omniworkforce.ph", "Recruiters & HR", true],
    ["recruitment@omniworkforce.ph", "Recruitment", false],
    ["payroll@omniworkforce.ph", "Payroll Officers", false],
    ["employee@omniworkforce.ph", "Agent/Employee", false],
  ];
  for (const [email, role, manager] of expected) {
    const token = await signIn(email);
    const r = await call("GET", "/api/agent-tasks", { token });
    assert.equal(r.status, 200, email);
    assert.equal(r.body.canAssign, manager, email);
    const mine = r.body.tasks.filter((task) => task.is_mine);
    assert.equal(mine.length, DEMO_TASKS_BY_ROLE[role].length, `${email} should have its own ${DEMO_TASKS_BY_ROLE[role].length} tasks`);
    assert.ok(mine.every((task) => task.assignee_email === email));
    // people who are not managers see nothing but their own tasks
    if (!manager) assert.equal(r.body.tasks.length, mine.length, `${email} must not see other people's tasks`);
    else assert.ok(r.body.tasks.length > mine.length, `${email} also sees the team's tasks`);
  }

  // the support teams' work is about their own department
  const payroll = await call("GET", "/api/agent-tasks", { token: await signIn("payroll@omniworkforce.ph") });
  assert.ok(payroll.body.tasks.some((task) => task.category === "Payroll & Benefits"));
  const recruitment = await call("GET", "/api/agent-tasks", { token: await signIn("recruitment@omniworkforce.ph") });
  assert.ok(recruitment.body.tasks.some((task) => task.category === "Recruitment & Hiring"));
});

test("only Admin and HR see everyone's tasks and can assign; other roles are refused", async () => {
  const agent = await signIn("employee@omniworkforce.ph");
  assert.equal((await call("GET", "/api/agent-tasks/agents", { token: agent })).status, 403);
  assert.equal(
    (await call("POST", "/api/agent-tasks", { token: agent, body: { assignedTo: 1, title: "Give myself work" } })).status,
    403
  );
  assert.equal((await call("GET", "/api/agent-tasks")).status, 401);

  // Recruitment and Payroll have their own queue but cannot hand out work
  for (const email of ["payroll@omniworkforce.ph", "recruitment@omniworkforce.ph"]) {
    const token = await signIn(email);
    assert.equal((await call("GET", "/api/agent-tasks/agents", { token })).status, 403, email);
    assert.equal((await call("POST", "/api/agent-tasks", { token, body: { assignedTo: 1, title: "Give myself work" } })).status, 403, email);
  }

  const hr = await signIn("hr@omniworkforce.ph");
  const all = await call("GET", "/api/agent-tasks", { token: hr });
  assert.equal(all.status, 200);
  assert.equal(all.body.canAssign, true);
  // HR can hand out work to agents, Recruitment, Payroll and HR, but not up to the Admin Office
  const agents = await call("GET", "/api/agent-tasks/agents", { token: hr });
  assert.deepEqual(
    agents.body.agents.map((a) => a.email).sort(),
    ["employee@omniworkforce.ph", "hr@omniworkforce.ph", "payroll@omniworkforce.ph", "recruitment@omniworkforce.ph"]
  );
  const admin = await signIn("admin@omniworkforce.ph");
  const fromAdmin = await call("GET", "/api/agent-tasks/agents", { token: admin });
  assert.ok(fromAdmin.body.agents.some((a) => a.email === "admin@omniworkforce.ph"));
});

test("HR assigns a task, the agent is told, and bad input is refused", async () => {
  const hr = await signIn("hr@omniworkforce.ph");
  const agent = await signIn("employee@omniworkforce.ph");
  const agents = (await call("GET", "/api/agent-tasks/agents", { token: hr })).body.agents.filter((a) => a.email === "employee@omniworkforce.ph");

  const bad = await call("POST", "/api/agent-tasks", { token: hr, body: { assignedTo: agents[0].id, title: "x", priority: "Soon" } });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.errors.length >= 2);

  // HR cannot give work up to the Admin Office
  const adminUser = await db.query("SELECT id FROM users WHERE email = 'admin@omniworkforce.ph'");
  const wrongPerson = await call("POST", "/api/agent-tasks", { token: hr, body: { assignedTo: Number(adminUser.rows[0].id), title: "Approve my budget" } });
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

test("HR and Admin can give work to Recruitment and Payroll, and those people can finish it", async () => {
  const hr = await signIn("hr@omniworkforce.ph");
  const admin = await signIn("admin@omniworkforce.ph");
  const payrollToken = await signIn("payroll@omniworkforce.ph");
  const recruitmentToken = await signIn("recruitment@omniworkforce.ph");
  const idOf = async (email) => Number((await db.query("SELECT id FROM users WHERE email = $1", [email])).rows[0].id);

  const forPayroll = await call("POST", "/api/agent-tasks", {
    token: hr,
    body: { assignedTo: await idOf("payroll@omniworkforce.ph"), title: "Recheck the night-differential totals", category: "Payroll & Benefits", priority: "High" },
  });
  assert.equal(forPayroll.status, 201, JSON.stringify(forPayroll.body));
  assert.equal(forPayroll.body.task.category, "Payroll & Benefits");

  const forRecruitment = await call("POST", "/api/agent-tasks", {
    token: admin,
    body: { assignedTo: await idOf("recruitment@omniworkforce.ph"), title: "Fill the 3 open chat-support roles", category: "Recruitment & Hiring" },
  });
  assert.equal(forRecruitment.status, 201);

  // Admin can give work to HR; HR can give work to HR (itself)
  const forHr = await call("POST", "/api/agent-tasks", {
    token: admin,
    body: { assignedTo: await idOf("hr@omniworkforce.ph"), title: "Prepare the quarterly people review", category: "HR & People Ops" },
  });
  assert.equal(forHr.status, 201);

  const mine = await call("GET", "/api/agent-tasks", { token: payrollToken });
  assert.ok(mine.body.tasks.some((task) => task.title === "Recheck the night-differential totals"));
  assert.ok(!mine.body.tasks.some((task) => task.title === "Fill the 3 open chat-support roles"), "payroll must not see recruitment's task");

  // the owner moves it along; another department cannot
  const task = forPayroll.body.task;
  assert.equal((await call("PATCH", `/api/agent-tasks/${task.id}/status`, { token: recruitmentToken, body: { status: "Done" } })).status, 404);
  const done = await call("PATCH", `/api/agent-tasks/${task.id}/status`, { token: payrollToken, body: { status: "Done" } });
  assert.equal(done.status, 200);
  assert.equal(done.body.task.status, "Done");

  // invalid category is refused
  const bad = await call("POST", "/api/agent-tasks", {
    token: hr,
    body: { assignedTo: await idOf("payroll@omniworkforce.ph"), title: "Something odd", category: "Cooking" },
  });
  assert.equal(bad.status, 400);
});

test("an older database (before every role had tasks) gets the new categories and the other roles' sample tasks", async () => {
  // Make the table look like it did before: shorter category list, and no tasks for the support roles.
  await db.query(`
    ALTER TABLE agent_tasks DROP CONSTRAINT IF EXISTS agent_tasks_category_check;
    ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_category_check
      CHECK (category IN ('Customer Queue', 'Quality & Coaching', 'Training & Compliance', 'Back-office', 'Scheduling')) NOT VALID;
  `);
  const insertPayrollTask = () =>
    db.query(
      `INSERT INTO agent_tasks (assigned_to, title, category)
       SELECT id, 'Category check', 'Payroll & Benefits' FROM users WHERE email = 'payroll@omniworkforce.ph'`
    );
  await assert.rejects(insertPayrollTask, { code: "23514" }); // the old list refuses the new category

  await db.query(
    `DELETE FROM agent_tasks WHERE assigned_to IN
       (SELECT id FROM users WHERE email <> 'employee@omniworkforce.ph' AND email LIKE '%@omniworkforce.ph')`
  );
  const before = (await db.query("SELECT count(*)::int AS n FROM agent_tasks")).rows[0].n;

  await applySchema(db); // what every start-up does
  await insertPayrollTask(); // now accepted
  await db.query("DELETE FROM agent_tasks WHERE title = 'Category check'");

  const everyone = ["admin", "hr", "recruitment", "payroll", "employee"].map((who) => `${who}@omniworkforce.ph`);
  const added = await seedDemoAgentTasks(db, everyone);
  const expected = Object.entries(DEMO_TASKS_BY_ROLE)
    .filter(([role]) => role !== "Agent/Employee")
    .reduce((sum, [, list]) => sum + list.length, 0);
  assert.equal(added, expected);
  const after = (await db.query("SELECT count(*)::int AS n FROM agent_tasks")).rows[0].n;
  assert.equal(after, before + expected);
  assert.equal(await seedDemoAgentTasks(db, everyone), 0); // and a second start adds nothing
});
