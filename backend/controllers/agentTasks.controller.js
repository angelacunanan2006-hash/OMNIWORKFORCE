import AgentTask from "../models/AgentTask.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { ROLES } from "../constants/roles.js";
import { emitToUser } from "../sockets/index.js";
import { notifyUser } from "../services/notify.js";
import {
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  parseTaskId,
  rolesAssignableBy,
  summarizeTasks,
  validateNewTask,
  validateStatus,
} from "../services/agentTaskRules.js";

// Admin and HR hand out and watch the work. Every role (agents, Recruitment, Payroll, HR and Admin)
// has its own queue and works the tasks assigned to it.
export const MANAGER_ROLES = [ROLES.ADMIN, ROLES.RECRUITERS_HR];

function isManager(user) {
  return MANAGER_ROLES.includes(user.role);
}

export const list = asyncHandler(async (req, res) => {
  const manager = isManager(req.user);
  const rows = manager ? await AgentTask.listAll() : await AgentTask.listForUser(req.user.id);
  // is_mine lets the screen show "Start" / "Mark done" on a manager's own tasks only.
  const tasks = rows.map((task) => ({ ...task, is_mine: Number(task.assigned_to) === Number(req.user.id) }));
  res.json({
    canAssign: manager,
    tasks,
    summary: summarizeTasks(tasks),
    options: { categories: TASK_CATEGORIES, priorities: TASK_PRIORITIES, statuses: TASK_STATUSES },
  });
});

export const listAgents = asyncHandler(async (req, res) => {
  res.json({ agents: await AgentTask.listAssignable(rolesAssignableBy(req.user.role)) });
});

export const create = asyncHandler(async (req, res) => {
  const checked = validateNewTask(req.body);
  if (checked.errors) return res.status(400).json({ error: checked.errors[0], errors: checked.errors });

  // Admin can give work to anyone; HR to the agents, Recruitment, Payroll and HR (never up to Admin).
  const assignee = await AgentTask.findAgentById(checked.value.assignedTo);
  if (!assignee || !rolesAssignableBy(req.user.role).includes(assignee.role)) {
    return res.status(400).json({ error: "You cannot give a task to that account. Choose one from the list." });
  }

  const task = await AgentTask.create({ ...checked.value, assignedBy: req.user.id });
  emitToUser(task.assigned_to, "agent-task:created", task);
  await notifyUser(
    task.assigned_to,
    "New task in your queue",
    `${task.priority} priority · ${task.category}: ${task.title}`
  );
  res.status(201).json({ task });
});

export const updateStatus = asyncHandler(async (req, res) => {
  const id = parseTaskId(req.params.id);
  if (!id) return res.status(400).json({ error: "That task id is not valid." });

  const status = validateStatus(req.body?.status);
  if (!status) return res.status(400).json({ error: `Status must be one of: ${TASK_STATUSES.join(", ")}.` });

  const existing = await AgentTask.findById(id);
  // The same answer for "no such task" and "not yours", so ids can't be probed.
  if (!existing || (!isManager(req.user) && Number(existing.assigned_to) !== Number(req.user.id))) {
    return res.status(404).json({ error: "Task not found." });
  }

  const task = existing.status === status ? existing : await AgentTask.setStatus(id, status);
  if (existing.status !== status) {
    emitToUser(task.assigned_to, "agent-task:updated", task);
    // Tell whoever assigned it when the agent finishes it.
    if (status === "Done" && task.assigned_by && Number(task.assigned_by) !== Number(req.user.id)) {
      emitToUser(task.assigned_by, "agent-task:updated", task);
      await notifyUser(task.assigned_by, "Task completed", `${task.assignee_name} finished: ${task.title}`);
    }
  }
  res.json({ task });
});
