import { Router } from "express";
import * as payrollController from "../controllers/payroll.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";
import { auditRoute } from "../services/audit.js";

const router = Router();

// Matches Payroll Dashboard + ATS & Payroll Sync in the feature table —
// Admin and Payroll Officers only. Employee self-service payslips use the
// separate payroll-runs/me/payslips route with role-scoped access.
const canManagePayroll = requireRole(ROLES.ADMIN, ROLES.PAYROLL);

router.get("/", requireAuth, auditRoute("payroll.list", { entityType: "payroll_record" }), canManagePayroll, payrollController.getAll);
router.get("/:id", requireAuth, auditRoute("payroll.view", { entityType: "payroll_record" }), canManagePayroll, payrollController.getOne);
router.post("/", requireAuth, auditRoute("payroll.create", { entityType: "payroll_record", fields: true }), canManagePayroll, payrollController.create);
router.patch("/:id", requireAuth, auditRoute("payroll.update", { entityType: "payroll_record", fields: true }), canManagePayroll, payrollController.update);
router.delete("/:id", requireAuth, auditRoute("payroll.delete", { entityType: "payroll_record" }), canManagePayroll, payrollController.remove);

export default router;
