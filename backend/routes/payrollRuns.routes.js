import { Router } from "express";
import * as payrollRunsController from "../controllers/payrollRuns.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";
import { auditRoute } from "../services/audit.js";

const router = Router();
const canManagePayroll = requireRole(ROLES.ADMIN, ROLES.PAYROLL);

router.get("/", requireAuth, auditRoute("payroll_run.list", { entityType: "payroll_run" }), canManagePayroll, payrollRunsController.getAll);
router.post("/", requireAuth, auditRoute("payroll_run.create", { entityType: "payroll_run", fields: true }), canManagePayroll, payrollRunsController.create);
router.get(
  "/me/payslips",
  requireAuth,
  auditRoute("payslip.view_own", { entityType: "payslip" }),
  requireRole(ROLES.ADMIN, ROLES.PAYROLL, ROLES.RECRUITERS_HR, ROLES.RECRUITMENT, ROLES.EMPLOYEE),
  payrollRunsController.getMyPayslips
);
router.get("/:id", requireAuth, auditRoute("payroll_run.view", { entityType: "payroll_run" }), canManagePayroll, payrollRunsController.getOne);
router.patch("/:id/status", requireAuth, auditRoute("payroll_run.status_change", { entityType: "payroll_run", fields: true }), canManagePayroll, payrollRunsController.updateStatus);
router.patch("/:runId/payslips/:slipId", requireAuth, auditRoute("payslip.update", { entityType: "payslip", idParam: "slipId", fields: true }), canManagePayroll, payrollRunsController.updatePayslipLines);

export default router;
