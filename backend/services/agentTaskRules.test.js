import test from "node:test";
import assert from "node:assert/strict";
import { ROLES } from "../constants/roles.js";
import {
  ROLES_WITH_TASKS,
  TASK_CATEGORIES,
  parseTaskId,
  rolesAssignableBy,
  summarizeTasks,
  validateNewTask,
  validateStatus,
} from "./agentTaskRules.js";
import { DEMO_AGENT_TASKS, DEMO_TASKS_BY_ROLE, demoTasksAreValid } from "./agentTaskSeed.js";

const good = { assignedTo: 7, title: "Call back 5 members", category: "Customer Queue", priority: "High" };

test("a complete task is accepted and cleaned up", () => {
  const out = validateNewTask({ ...good, title: "  Call back 5 members  ", description: " details ", dueAt: "2030-01-02T03:04:05Z" });
  assert.equal(out.errors, undefined);
  assert.equal(out.value.title, "Call back 5 members");
  assert.equal(out.value.description, "details");
  assert.equal(out.value.dueAt, "2030-01-02T03:04:05.000Z");
});

test("category, priority and due date are optional and get sensible defaults", () => {
  const out = validateNewTask({ assignedTo: 7, title: "Refresh CRM notes" });
  assert.equal(out.value.category, TASK_CATEGORIES[0]);
  assert.equal(out.value.priority, "Normal");
  assert.equal(out.value.dueAt, null);
});

test("every problem is reported, in plain words", () => {
  const out = validateNewTask({ assignedTo: "abc", title: "x", category: "Cooking", priority: "Whenever", dueAt: "not a date" });
  assert.equal(out.value, undefined);
  assert.equal(out.errors.length, 5);
  assert.ok(out.errors.every((message) => typeof message === "string" && message.endsWith(".")));
});

test("bad shapes never throw", () => {
  for (const body of [undefined, null, "text", 42, [], {}]) {
    assert.ok(validateNewTask(body).errors.length > 0);
  }
  assert.ok(validateNewTask({ ...good, dueAt: 12345 }).errors.length > 0);
});

test("over-long titles and details are refused; control characters are stripped", () => {
  assert.ok(validateNewTask({ ...good, title: "a".repeat(121) }).errors.length > 0);
  assert.ok(validateNewTask({ ...good, description: "a".repeat(1001) }).errors.length > 0);
  assert.equal(validateNewTask({ ...good, title: "Queue\u0000 sweep" }).value.title, "Queue sweep");
});

test("status and id helpers", () => {
  assert.equal(validateStatus("Done"), "Done");
  assert.equal(validateStatus("done"), null);
  assert.equal(validateStatus(undefined), null);
  assert.equal(parseTaskId("12"), 12);
  assert.equal(parseTaskId("0"), null);
  assert.equal(parseTaskId("1; DROP TABLE users"), null);
});

test("the summary counts open, finished and overdue work", () => {
  const now = new Date("2030-01-01T12:00:00Z");
  const tasks = [
    { status: "To Do", due_at: "2030-01-01T10:00:00Z" },
    { status: "In Progress", due_at: "2030-01-02T10:00:00Z" },
    { status: "Done", due_at: "2029-12-31T10:00:00Z" },
    { status: "To Do", due_at: null },
  ];
  assert.deepEqual(summarizeTasks(tasks, now), { total: 4, todo: 2, inProgress: 1, done: 1, overdue: 1 });
});

test("the demo BPO tasks are all valid and cover the main kinds of agent work", () => {
  assert.equal(demoTasksAreValid(), true);
  const kinds = new Set(DEMO_AGENT_TASKS.map((task) => task[2]));
  for (const kind of ["Customer Queue", "Quality & Coaching", "Training & Compliance", "Back-office", "Scheduling"]) {
    assert.ok(kinds.has(kind), `the agent's list is missing ${kind}`);
  }
});

test("every role has its own demo task list, and together they use every category", () => {
  assert.deepEqual(Object.keys(DEMO_TASKS_BY_ROLE).sort(), [...ROLES_WITH_TASKS].sort());
  for (const [role, list] of Object.entries(DEMO_TASKS_BY_ROLE)) {
    assert.ok(list.length >= 6, `${role} should have a realistic list`);
    const statuses = new Set(list.map((task) => task[4]));
    assert.ok(statuses.has("To Do") && statuses.has("Done"), `${role} should show open and finished work`);
    const titles = list.map((task) => task[0]);
    assert.equal(new Set(titles).size, titles.length, `${role} has a repeated title`);
  }
  const used = new Set(Object.values(DEMO_TASKS_BY_ROLE).flatMap((list) => list.map((task) => task[2])));
  assert.deepEqual([...used].sort(), [...TASK_CATEGORIES].sort());
});

test("who can give work to whom: Admin to everyone, HR to staff but never up to Admin", () => {
  assert.deepEqual(rolesAssignableBy(ROLES.ADMIN).sort(), [...ROLES_WITH_TASKS].sort());
  const fromHr = rolesAssignableBy(ROLES.RECRUITERS_HR);
  assert.ok(fromHr.includes(ROLES.EMPLOYEE) && fromHr.includes(ROLES.RECRUITMENT) && fromHr.includes(ROLES.PAYROLL));
  assert.equal(fromHr.includes(ROLES.ADMIN), false);
  for (const role of [ROLES.EMPLOYEE, ROLES.RECRUITMENT, ROLES.PAYROLL]) {
    assert.deepEqual(rolesAssignableBy(role), []);
  }
});
