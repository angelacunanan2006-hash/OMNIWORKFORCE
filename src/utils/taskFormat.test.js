import test from "node:test";
import assert from "node:assert/strict";
import { dueInfo, filterTasks, localInputToIso, nextStep, openTasks } from "./taskFormat.js";

const now = new Date("2030-03-01T12:00:00Z");
const hoursFromNow = (h) => new Date(now.getTime() + h * 3_600_000).toISOString();

test("due labels say how soon or how late a task is", () => {
  assert.deepEqual(dueInfo({ status: "To Do", due_at: hoursFromNow(-3) }, now), { text: "Overdue by 3 hours", overdue: true, soon: false });
  assert.equal(dueInfo({ status: "To Do", due_at: hoursFromNow(-0.2) }, now).text, "Overdue by minutes");
  assert.equal(dueInfo({ status: "To Do", due_at: hoursFromNow(0.3) }, now).text, "Due within the hour");
  assert.deepEqual(dueInfo({ status: "In Progress", due_at: hoursFromNow(2) }, now), { text: "Due in 2 hours", overdue: false, soon: true });
  assert.equal(dueInfo({ status: "To Do", due_at: hoursFromNow(1) }, now).text, "Due in 1 hour");
  assert.deepEqual(dueInfo({ status: "To Do", due_at: hoursFromNow(48) }, now), { text: "Due in 2 days", overdue: false, soon: false });
});

test("finished and undated tasks are never shown as late", () => {
  const done = dueInfo({ status: "Done", due_at: hoursFromNow(-10), completed_at: hoursFromNow(-5) }, now);
  assert.equal(done.overdue, false);
  assert.match(done.text, /^Finished /);
  assert.equal(dueInfo({ status: "To Do", due_at: null }, now).text, "No due time");
  assert.equal(dueInfo({ status: "To Do", due_at: "garbage" }, now).overdue, false);
  assert.equal(dueInfo(null, now).overdue, false);
});

test("filters by status and category", () => {
  const tasks = [
    { id: 1, status: "To Do", category: "Customer Queue" },
    { id: 2, status: "Done", category: "Customer Queue" },
    { id: 3, status: "To Do", category: "Scheduling" },
  ];
  assert.equal(filterTasks(tasks).length, 3);
  assert.deepEqual(filterTasks(tasks, "To Do").map((t) => t.id), [1, 3]);
  assert.deepEqual(filterTasks(tasks, "To Do", "Scheduling").map((t) => t.id), [3]);
  assert.deepEqual(filterTasks(undefined, "Done"), []);
  assert.deepEqual(openTasks(tasks).map((t) => t.id), [1, 3]);
});

test("each task offers one sensible next step", () => {
  assert.deepEqual(nextStep({ status: "To Do" }), { label: "Start", status: "In Progress" });
  assert.deepEqual(nextStep({ status: "In Progress" }), { label: "Mark done", status: "Done" });
  assert.equal(nextStep({ status: "Done" }).status, "To Do");
});

test("date-time input values turn into ISO strings, bad ones into nothing", () => {
  assert.equal(localInputToIso(""), "");
  assert.equal(localInputToIso("nope"), "");
  assert.match(localInputToIso("2030-03-01T09:30"), /^2030-03-01T\d\d:30:00\.000Z$/);
});
