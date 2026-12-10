import { Router } from "express";
import * as agentTasksController from "../controllers/agentTasks.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";
import { auditRoute } from "../services/audit.js";

const router = Router();

// The agent sees only their own queue; Admin and HR see everyone's and can assign work.
const canSeeTasks = requireRole(ROLES.EMPLOYEE, ROLES.ADMIN, ROLES.RECRUITERS_HR);
const canAssignTasks = requireRole(ROLES.ADMIN, ROLES.RECRUITERS_HR);

router.get("/", requireAuth, canSeeTasks, agentTasksController.list);
router.get("/agents", requireAuth, auditRoute("agent_task.agents", { entityType: "agent_task" }), canAssignTasks, agentTasksController.listAgents);
router.post("/", requireAuth, auditRoute("agent_task.create", { entityType: "agent_task", fields: true }), canAssignTasks, agentTasksController.create);
router.patch("/:id/status", requireAuth, auditRoute("agent_task.status", { entityType: "agent_task", fields: true }), canSeeTasks, agentTasksController.updateStatus);

export default router;
