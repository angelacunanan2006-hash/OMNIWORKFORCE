import { Router } from "express";
import * as jobPostingsController from "../controllers/jobPostings.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";
import { auditRoute } from "../services/audit.js";

const router = Router();
const canManagePostings = requireRole(ROLES.ADMIN);
const canViewPostings = requireRole(ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.RECRUITMENT);

router.get("/", requireAuth, canViewPostings, jobPostingsController.getAll);
// Changes are logged (who, which posting, which fields); refused attempts are logged too.
router.post("/", requireAuth, auditRoute("job_posting.create", { entityType: "job_posting", fields: true }), canManagePostings, jobPostingsController.create);
router.patch("/:id", requireAuth, auditRoute("job_posting.update", { entityType: "job_posting", fields: true }), canManagePostings, jobPostingsController.update);
router.delete("/:id", requireAuth, auditRoute("job_posting.delete", { entityType: "job_posting" }), canManagePostings, jobPostingsController.remove);

export default router;
