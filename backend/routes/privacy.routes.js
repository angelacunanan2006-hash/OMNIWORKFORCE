import express from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { ROLES } from "../constants/roles.js";
import * as privacyController from "../controllers/privacy.controller.js";

const router = express.Router();

// Personal-data requests (a copy of someone's data, or removing what identifies them): Admin Office only.
router.post("/export", requireAuth, requireRole(ROLES.ADMIN), privacyController.exportPerson);
router.post("/erase", requireAuth, requireRole(ROLES.ADMIN), privacyController.erasePerson);

export default router;
