import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";
import { exportAuditLogs, getAuditLogs } from "../controllers/audit.controller.js";

const router = Router();

// Only the Admin Office can read the audit trail. There is deliberately no route that
// edits or deletes entries (and the database blocks it too).
router.get("/", requireAuth, requireRole(ROLES.ADMIN), getAuditLogs);
router.get("/export", requireAuth, requireRole(ROLES.ADMIN), exportAuditLogs);

export default router;
