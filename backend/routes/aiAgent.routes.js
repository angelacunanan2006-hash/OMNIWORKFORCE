import express from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import * as aiAgentController from "../controllers/aiAgent.controller.js";

const router = express.Router();

router.get("/capabilities", requireAuth, aiAgentController.getCapabilities);
router.post("/chat", requireAuth, aiAgentController.chat);
router.post("/chat/stream", requireAuth, aiAgentController.chatStream);
router.post("/approve", requireAuth, aiAgentController.decideApproval);

export default router;
