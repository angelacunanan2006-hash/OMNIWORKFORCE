import { Router } from "express";
import * as usersController from "../controllers/users.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";

const router = Router();

// Public authentication & one-time first-run setup endpoints
router.get("/setup-status", usersController.getSetupStatus);
router.post("/setup-claim", usersController.claimInitialPassword);
router.get("/captcha", usersController.getCaptcha);
router.post("/captcha/verify", usersController.verifyCaptcha);
router.post("/login", usersController.login);
router.post("/password/forgot", usersController.requestPasswordReset);
router.post("/password/reset", usersController.resetPassword);

// Authenticated self-service password rotation
router.patch("/me/password", requireAuth, usersController.changeOwnPassword);

// User directory & staff management (controller enforces that Recruiters & HR
// cannot create, promote to, modify, or delete Admin Office / Payroll Officers accounts)
const canManageUsers = requireRole(ROLES.ADMIN, ROLES.RECRUITERS_HR);

router.get("/", requireAuth, canManageUsers, usersController.getAll);
router.get("/:id", requireAuth, canManageUsers, usersController.getOne);
router.post("/", requireAuth, canManageUsers, usersController.create);
router.patch("/:id", requireAuth, canManageUsers, usersController.update);
router.delete("/:id", requireAuth, canManageUsers, usersController.remove);

// Password reset for other accounts is strictly Admin Office only
router.patch("/:id/password", requireAuth, requireRole(ROLES.ADMIN), usersController.changePassword);

export default router;
