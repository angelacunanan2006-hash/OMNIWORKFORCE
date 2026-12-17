import { Router } from "express";
import * as usersController from "../controllers/users.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";
import { auditRoute } from "../services/audit.js";

const router = Router();

// Public authentication & one-time first-run setup endpoints
router.get("/setup-status", usersController.getSetupStatus);
router.post("/setup-claim", usersController.claimInitialPassword);
router.get("/captcha", usersController.getCaptcha);
router.post("/captcha/verify", usersController.verifyCaptcha);
router.post("/login", usersController.login);
router.post("/login/mfa", usersController.loginMfa);
router.post("/password/forgot", usersController.requestPasswordReset);
router.post("/password/reset", usersController.resetPassword);

// Who is signed in right now. The browser asks this after a page refresh to confirm that the sign-in it
// kept for this tab is still valid (requireAuth also rejects a deleted account or an ended session).
router.get("/me", requireAuth, usersController.getMe);

// Signing out: cancels this sign-in token on the server.
router.post("/logout", requireAuth, usersController.logout);

// Ends every sign-in of the person asking, on all their devices.
router.post("/me/sign-out-everywhere", requireAuth, usersController.signOutEverywhere);

// Where the person is signed in (their own sign-ins) and signing one of them out.
router.get("/me/sessions", requireAuth, usersController.listMySessions);
router.delete("/me/sessions/:jti", requireAuth, usersController.endMySession);

// Authenticated self-service password rotation
router.patch("/me/password", requireAuth, auditRoute("auth.password.change_own", { entityType: "user" }), usersController.changeOwnPassword);

// Multi-factor authentication (authenticator app). These are the ONLY routes a session that
// still has to enrol in MFA may call (enforced in requireAuth).
router.get("/me/mfa", requireAuth, usersController.getMfaStatus);
router.post("/me/mfa/setup", requireAuth, usersController.startMfaSetup);
router.post("/me/mfa/enable", requireAuth, usersController.enableMfa);
router.post("/me/mfa/disable", requireAuth, usersController.disableMfa);

// User directory & staff management (controller enforces that Recruiters & HR
// cannot create, promote to, modify, or delete Admin Office / Payroll Officers accounts)
const canManageUsers = requireRole(ROLES.ADMIN, ROLES.RECRUITERS_HR);

router.get("/", requireAuth, auditRoute("user.list", { entityType: "user" }), canManageUsers, usersController.getAll);
router.get("/:id", requireAuth, auditRoute("user.view", { entityType: "user" }), canManageUsers, usersController.getOne);
router.post("/", requireAuth, auditRoute("user.create", { entityType: "user", fields: true }), canManageUsers, usersController.create);
router.patch("/:id", requireAuth, auditRoute("user.update", { entityType: "user", fields: true }), canManageUsers, usersController.update);
router.delete("/:id", requireAuth, auditRoute("user.delete", { entityType: "user" }), canManageUsers, usersController.remove);

// Password reset for other accounts is strictly Admin Office only
router.patch("/:id/password", requireAuth, auditRoute("user.password.reset_by_admin", { entityType: "user" }), requireRole(ROLES.ADMIN), usersController.changePassword);
router.delete("/:id/mfa", requireAuth, requireRole(ROLES.ADMIN), usersController.adminResetMfa);

export default router;
