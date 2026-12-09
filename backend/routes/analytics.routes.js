import { Router } from "express";
import * as analyticsController from "../controllers/analytics.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { auditRoute } from "../services/audit.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";

const router = Router();

// All analytics endpoints require verified JWT authentication.
// Individual metrics inside the response are strictly RBAC-scoped server-side.
router.get("/overview", requireAuth, analyticsController.getOverview);
router.post("/ai-brief", requireAuth, auditRoute("analytics.ai_brief", { entityType: "analytics" }), analyticsController.getAiBrief);

// AI announcement drafting matches Main Board posting permissions
router.post(
  "/draft-announcement",
  requireAuth,
  requireRole(ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.PAYROLL),
  analyticsController.draftAnnouncement
);

export default router;
