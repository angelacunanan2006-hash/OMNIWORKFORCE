import { Router } from "express";
import * as applicantsController from "../controllers/applicants.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";
import { auditRoute } from "../services/audit.js";

const router = Router();

// Viewing and creating (sourcing/referring) applicants matches everyone
// who has access to EITHER applicant-facing dashboard — Recruitment
// (job postings + read-only pipeline) or Recruiters & HR (the editable one)
const canSourceApplicants = requireRole(ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.RECRUITMENT);

// Advancing stages is enforced in the controller:
// - Admin Office: full stage control including final hiring approval ("Hired & Onboarded")
// - Recruiters & HR: screening/interview stages + requesting Admin hiring approval
// - Recruitment: read access + requesting Admin hiring approval only
const canUpdateApplicant = requireRole(ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.RECRUITMENT);

router.get("/", requireAuth, auditRoute("applicant.list", { entityType: "applicant" }), canSourceApplicants, applicantsController.getAll);
router.get("/:id", requireAuth, auditRoute("applicant.view", { entityType: "applicant" }), canSourceApplicants, applicantsController.getOne);
router.post("/", requireAuth, auditRoute("applicant.create", { entityType: "applicant", fields: true }), canSourceApplicants, applicantsController.create);
router.patch("/:id", requireAuth, auditRoute("applicant.update", { entityType: "applicant", fields: true }), canUpdateApplicant, applicantsController.update);

// Deleting an applicant record outright is a bigger action — Admin only
router.delete("/:id", requireAuth, auditRoute("applicant.delete", { entityType: "applicant" }), requireRole(ROLES.ADMIN), applicantsController.remove);

export default router;
