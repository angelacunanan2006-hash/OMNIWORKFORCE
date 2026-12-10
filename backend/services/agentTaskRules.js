// What a BPO work-queue task may contain. Kept free of database and Express code so it can be
// tested on its own and reused by both the routes and the demo seed.
import { ROLES } from "../constants/roles.js";

// The first five are the contact-centre agent's day; the last four are the support departments of a
// BPO company (hiring, payroll, people operations, and operations oversight).
export const TASK_CATEGORIES = [
  "Customer Queue",
  "Quality & Coaching",
  "Training & Compliance",
  "Back-office",
  "Scheduling",
  "Recruitment & Hiring",
  "Payroll & Benefits",
  "HR & People Ops",
  "Operations & Admin",
];

// Every role has its own task queue. Admin hands out work to anyone; HR hands it out to the agents
// and the support teams (and to HR itself), but never "upwards" to the Admin Office.
export const ROLES_WITH_TASKS = [ROLES.EMPLOYEE, ROLES.RECRUITMENT, ROLES.PAYROLL, ROLES.RECRUITERS_HR, ROLES.ADMIN];

export function rolesAssignableBy(managerRole) {
  if (managerRole === ROLES.ADMIN) return [...ROLES_WITH_TASKS];
  if (managerRole === ROLES.RECRUITERS_HR) {
    return [ROLES.EMPLOYEE, ROLES.RECRUITMENT, ROLES.PAYROLL, ROLES.RECRUITERS_HR];
  }
  return [];
}
export const TASK_PRIORITIES = ["Low", "Normal", "High", "Urgent"];
export const TASK_STATUSES = ["To Do", "In Progress", "Done"];

const TITLE_MIN = 3;
const TITLE_MAX = 120;
const DESCRIPTION_MAX = 1000;

function text(value) {
  return typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim() : "";
}

/**
 * Checks the body of "assign a task". Returns { value } when it is fine, or { errors } listing
 * every problem in plain words, so the screen can show them all at once.
 */
export function validateNewTask(body) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const errors = [];

  const assignedTo = Number(input.assignedTo);
  if (!Number.isInteger(assignedTo) || assignedTo <= 0) errors.push("Choose who gets this task.");

  const title = text(input.title);
  if (title.length < TITLE_MIN) errors.push(`The task title needs at least ${TITLE_MIN} characters.`);
  if (title.length > TITLE_MAX) errors.push(`The task title can be at most ${TITLE_MAX} characters.`);

  const description = text(input.description);
  if (description.length > DESCRIPTION_MAX) errors.push(`The details can be at most ${DESCRIPTION_MAX} characters.`);

  const category = input.category == null || input.category === "" ? TASK_CATEGORIES[0] : input.category;
  if (!TASK_CATEGORIES.includes(category)) errors.push(`Category must be one of: ${TASK_CATEGORIES.join(", ")}.`);

  const priority = input.priority == null || input.priority === "" ? "Normal" : input.priority;
  if (!TASK_PRIORITIES.includes(priority)) errors.push(`Priority must be one of: ${TASK_PRIORITIES.join(", ")}.`);

  let dueAt = null;
  if (input.dueAt != null && input.dueAt !== "") {
    const parsed = new Date(input.dueAt);
    if (typeof input.dueAt !== "string" || Number.isNaN(parsed.getTime())) {
      errors.push("The due date is not a valid date.");
    } else {
      dueAt = parsed.toISOString();
    }
  }

  if (errors.length) return { errors };
  return { value: { assignedTo, title, description, category, priority, dueAt } };
}

export function validateStatus(raw) {
  return TASK_STATUSES.includes(raw) ? raw : null;
}

export function parseTaskId(raw) {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

// Counts for the little summary strip above the queue.
export function summarizeTasks(tasks, now = new Date()) {
  const summary = { total: tasks.length, todo: 0, inProgress: 0, done: 0, overdue: 0 };
  for (const task of tasks) {
    if (task.status === "Done") summary.done += 1;
    else {
      if (task.status === "In Progress") summary.inProgress += 1;
      else summary.todo += 1;
      if (task.due_at && new Date(task.due_at) < now) summary.overdue += 1;
    }
  }
  return summary;
}
